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

export const DEFAULT_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite'
];

const QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 429: daily / per-minute quota exhausted
const OVERLOAD_COOLDOWN_MS = 2 * 60 * 1000; // 503: model overloaded
const TIMEOUT_COOLDOWN_MS = 60 * 1000;
const UNAVAILABLE_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 404 / 400: model not usable with this key

const cooldownUntil = new Map<string, number>();
const clients = new Map<string, GoogleGenAI>();

export function getGeminiApiKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = [env.GEMINI_API_KEY, env.GOOGLE_API_KEY, ...(env.GEMINI_API_KEYS || '').split(',')];
  return [...new Set(raw.map(key => (key || '').trim().replace(/^["']|["']$/g, '')).filter(Boolean))];
}

export function getGeminiModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const custom = (env.GEMINI_MODELS || '').split(',').map(m => m.trim()).filter(Boolean);
  return custom.length ? custom : DEFAULT_GEMINI_MODELS;
}

export function hasGeminiKey(): boolean {
  return getGeminiApiKeys().length > 0;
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
  timeoutMs?: number;
}

export async function generateGeminiText(request: GeminiTextRequest): Promise<{ text: string; model: string }> {
  const keys = getGeminiApiKeys();
  if (!keys.length) throw new Error('GEMINI_API_KEY is not configured');
  const models = getGeminiModels();
  const failures: string[] = [];
  let lastError: unknown;

  for (const model of models) {
    for (let index = 0; index < keys.length; index++) {
      const key = keys[index];
      const slot = `${index}:${model}`;
      const label = keyLabel(key, index);
      if ((cooldownUntil.get(slot) || 0) > Date.now()) continue;

      let client = clients.get(key);
      if (!client) {
        client = new GoogleGenAI({ apiKey: key });
        clients.set(key, client);
      }

      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await Promise.race([
          client.models.generateContent({
            model,
            contents: request.prompt,
            config: {
              systemInstruction: request.systemInstruction,
              ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
              ...(request.topP !== undefined ? { topP: request.topP } : {}),
              ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {})
            }
          }),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error(`${request.source} Gemini timeout`)), request.timeoutMs ?? 15000);
          })
        ]);
        const text = response.text?.trim();
        if (text) {
          if (failures.length) {
            serverLog(request.source, 'warn', `Gemini fallback used ${model} ${label} after: ${failures.join('; ')}`);
          }
          return { text, model };
        }
        failures.push(`${model} ${label}: empty answer`);
      } catch (error: any) {
        lastError = error;
        const info = classifyGeminiError(error);
        cooldownUntil.set(slot, Date.now() + info.cooldownMs);
        failures.push(`${model} ${label}: ${info.code} ${info.short}`);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }
  }

  const summary = failures.length ? failures.join('; ') : 'all models are cooling down after quota errors';
  serverLog(request.source, 'error', `All Gemini models failed: ${summary}`);
  throw new Error(`All configured Gemini models failed: ${summary}`, { cause: lastError });
}

/** Test helper. */
export function resetGeminiCooldowns(): void {
  cooldownUntil.clear();
  clients.clear();
}
