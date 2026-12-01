/**
 * Shared Gemini text generation with key rotation, model fallback and quota cooldowns.
 *
 * Keys:   GEMINI_API_KEY, GOOGLE_API_KEY and optional comma-separated GEMINI_API_KEYS.
 * Models: GEMINI_MODELS (comma-separated) overrides DEFAULT_GEMINI_MODELS.
 *
 * Every model on the free tier has its own daily quota, so a long fallback chain keeps
 * the bots on real AI instead of canned phrases. A (key, model) pair that hits its quota
 * is skipped until the quota resets instead of being retried on every message.
 */
import { GoogleGenAI } from '@google/genai';
import { serverLog } from './serverLog';
import { generateWithFallbackProviders, getConfiguredProviders, resetProviderCooldowns } from './aiProviders';

// Fastest reliable model first. Measured on the free tier (Dec 2026): gemini-2.5-flash
// with thinking off answers in ~0.6-1s and keeps the character from the system prompt,
// while the 3.x flash models are often overloaded (503) or take 15-25s. They stay in
// the chain as fallbacks; overloaded models are skipped for a few minutes.
export const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite'
];

const DEFAULT_ATTEMPT_TIMEOUT_MS = 6000;
const DEFAULT_TOTAL_BUDGET_MS = 15000;

const QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 429: daily / per-minute quota exhausted
const OVERLOAD_COOLDOWN_MS = 2 * 60 * 1000; // 503: model overloaded
const TIMEOUT_COOLDOWN_MS = 60 * 1000;
const UNAVAILABLE_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 404 / 400: model not usable with this key

const cooldownUntil = new Map<string, number>();
const modelCooldownUntil = new Map<string, number>(); // overload/timeout affects the model on every key
const modelsWithoutThinkingConfig = new Set<string>();
const clients = new Map<string, GoogleGenAI>();

function isThinkingConfigRejected(error: any): boolean {
  const message = String(error?.message || error || '');
  return (Number(error?.status) === 400 || /"code"\s*:\s*400/.test(message)) && /invalid argument|thinking/i.test(message);
}

export function getGeminiApiKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = [env.GEMINI_API_KEY, env.GOOGLE_API_KEY, ...(env.GEMINI_API_KEYS || '').split(',')];
  return [...new Set(raw.map(key => (key || '').trim().replace(/^["']|["']$/g, '')).filter(Boolean))];
}

export function getGeminiModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const custom = (env.GEMINI_MODELS || '').split(',').map(m => m.trim()).filter(Boolean);
  return custom.length ? custom : DEFAULT_GEMINI_MODELS;
}

/** True when at least one AI backend (Gemini or another provider) is configured. */
export function hasGeminiKey(): boolean {
  return getGeminiApiKeys().length > 0 || getConfiguredProviders().length > 0;
}

function keyLabel(key: string, index: number): string {
  return `key#${index + 1}(…${key.slice(-4)})`;
}

export function classifyGeminiError(error: any): { code: number | string; cooldownMs: number; short: string } {
  const message = String(error?.message || error || '');
  const status = Number(error?.status || error?.code || (message.match(/"code"\s*:\s*(\d{3})/) || [])[1]) || 0;
  if (/timeout/i.test(message)) return { code: 'timeout', cooldownMs: TIMEOUT_COOLDOWN_MS, short: 'timeout' };
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
    const limit = message.match(/limit: (\d+)/);
    return { code: 429, cooldownMs: QUOTA_COOLDOWN_MS, short: `quota exceeded${limit ? ` (limit ${limit[1]})` : ''}` };
  }
  if (status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(message)) {
    return { code: 503, cooldownMs: OVERLOAD_COOLDOWN_MS, short: 'model overloaded' };
  }
  if (status === 404 || status === 400) {
    return { code: status, cooldownMs: UNAVAILABLE_COOLDOWN_MS, short: message.slice(0, 120) };
  }
  if (status === 401 || status === 403) {
    return { code: status, cooldownMs: UNAVAILABLE_COOLDOWN_MS, short: 'API key rejected' };
  }
  return { code: status || 'error', cooldownMs: TIMEOUT_COOLDOWN_MS, short: message.slice(0, 120) };
}

export interface GeminiTextRequest {
  source: string;
  systemInstruction: string;
  prompt: string;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  /** Per model attempt. */
  timeoutMs?: number;
  /** Whole fallback chain; after this the caller gets an error and uses its offline reply. */
  totalBudgetMs?: number;
}

/**
 * Generates text with every configured AI: Gemini (all keys × models) first, then
 * Groq / Cerebras / OpenRouter / Mistral / GitHub Models / custom, whichever keys exist.
 */
export async function generateGeminiText(request: GeminiTextRequest): Promise<{ text: string; model: string }> {
  const keys = getGeminiApiKeys();
  const hasOthers = getConfiguredProviders().length > 0;
  if (!keys.length && !hasOthers) throw new Error('No AI key configured (GEMINI_API_KEY, GROQ_API_KEY, …)');
  const models = keys.length ? getGeminiModels() : [];
  const failures: string[] = [];
  let lastError: unknown;

  const startedAt = Date.now();
  const totalBudget = request.totalBudgetMs ?? (hasOthers ? DEFAULT_TOTAL_BUDGET_MS + 8000 : DEFAULT_TOTAL_BUDGET_MS);
  // Leave room for the other providers when Gemini is slow.
  const geminiBudget = hasOthers ? Math.min(totalBudget - 7000, 12000) : totalBudget;

  for (const model of models) {
    if ((modelCooldownUntil.get(model) || 0) > Date.now()) continue;

    for (let index = 0; index < keys.length; index++) {
      const remaining = geminiBudget - (Date.now() - startedAt);
      if (remaining < 1500) {
        failures.push(`Gemini time budget ${geminiBudget}ms spent`);
        break;
      }
      const key = keys[index];
      const slot = `${index}:${model}`;
      const label = keyLabel(key, index);
      if ((cooldownUntil.get(slot) || 0) > Date.now()) continue;

      let client = clients.get(key);
      if (!client) {
        client = new GoogleGenAI({ apiKey: key });
        clients.set(key, client);
      }

      const attemptStarted = Date.now();
      const callModel = async (withThinkingOff: boolean) => {
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            client!.models.generateContent({
              model,
              contents: request.prompt,
              config: {
                systemInstruction: request.systemInstruction,
                ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
                ...(request.topP !== undefined ? { topP: request.topP } : {}),
                ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
                ...(withThinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {})
              }
            }),
            new Promise<never>((_, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error(`${request.source} Gemini timeout`)),
                Math.min(request.timeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS, remaining)
              );
            })
          ]);
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      };

      try {
        let response;
        const thinkingOff = !modelsWithoutThinkingConfig.has(model);
        try {
          response = await callModel(thinkingOff);
        } catch (error) {
          if (!thinkingOff || !isThinkingConfigRejected(error)) throw error;
          modelsWithoutThinkingConfig.add(model);
          response = await callModel(false);
        }
        const text = response.text?.trim();
        if (text) {
          const tookMs = Date.now() - attemptStarted;
          if (failures.length) {
            serverLog(request.source, 'warn', `Gemini fallback used ${model} ${label} in ${tookMs}ms after: ${failures.join('; ')}`);
          } else {
            serverLog(request.source, 'info', `Gemini ${model} ${label} answered in ${tookMs}ms`);
          }
          return { text, model };
        }
        failures.push(`${model} ${label}: empty answer`);
      } catch (error: any) {
        lastError = error;
        const info = classifyGeminiError(error);
        failures.push(`${model} ${label}: ${info.code} ${info.short}`);
        if (info.code === 503 || info.code === 'timeout') {
          // The model itself is slow/overloaded; other keys would wait just as long.
          modelCooldownUntil.set(model, Date.now() + info.cooldownMs);
          break;
        }
        cooldownUntil.set(slot, Date.now() + info.cooldownMs);
      }
    }
  }

  if (hasOthers) {
    const other = await generateWithFallbackProviders({
      source: request.source,
      systemInstruction: request.systemInstruction,
      prompt: request.prompt,
      temperature: request.temperature,
      topP: request.topP,
      maxOutputTokens: request.maxOutputTokens,
      timeoutMs: request.timeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS
    }, startedAt + totalBudget, failures);
    if (other) return other;
  }

  const summary = failures.length ? failures.join('; ') : 'all models are cooling down after quota errors';
  serverLog(request.source, 'error', `All Gemini models failed: ${summary}`);
  throw new Error(`All configured Gemini models failed: ${summary}`, { cause: lastError });
}

/** Test helper. */
export function resetGeminiCooldowns(): void {
  cooldownUntil.clear();
  modelCooldownUntil.clear();
  modelsWithoutThinkingConfig.clear();
  clients.clear();
  resetProviderCooldowns();
}
