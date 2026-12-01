/**
 * Extra AI providers behind Gemini. All of them speak the OpenAI-compatible
 * /chat/completions API, so one small client covers them. A provider is used only
 * when its key is set in Render → Environment; the model can be overridden with
 * <PROVIDER>_MODEL. Most of them have a free tier.
 */
import { serverLog } from './serverLog';
import { AiKeyKind, collectAiKeys } from './aiKeys';

export interface OpenAICompatibleProvider {
  id: string;
  name: string;
  baseUrl: string;
  keyEnv: string;
  modelEnv: string;
  defaultModel: string;
  extraHeaders?: Record<string, string>;
}

export const OPENAI_COMPATIBLE_PROVIDERS: OpenAICompatibleProvider[] = [
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', modelEnv: 'GROQ_MODEL', defaultModel: 'llama-3.3-70b-versatile' },
  { id: 'cerebras', name: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', keyEnv: 'CEREBRAS_API_KEY', modelEnv: 'CEREBRAS_MODEL', defaultModel: 'llama-3.3-70b' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', modelEnv: 'OPENROUTER_MODEL', defaultModel: 'meta-llama/llama-3.3-70b-instruct:free', extraHeaders: { 'X-Title': 'DustTown RP' } },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', keyEnv: 'DEEPSEEK_API_KEY', modelEnv: 'DEEPSEEK_MODEL', defaultModel: 'deepseek-chat' },
  { id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY', modelEnv: 'MISTRAL_MODEL', defaultModel: 'mistral-small-latest' },
  { id: 'github', name: 'GitHub Models', baseUrl: 'https://models.github.ai/inference', keyEnv: 'GITHUB_MODELS_TOKEN', modelEnv: 'GITHUB_MODELS_MODEL', defaultModel: 'openai/gpt-4.1-mini' },
  { id: 'custom', name: 'Custom', baseUrl: '', keyEnv: 'CUSTOM_AI_API_KEY', modelEnv: 'CUSTOM_AI_MODEL', defaultModel: '' }
];

const cooldownUntil = new Map<string, number>();

export interface ConfiguredProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

export function getConfiguredProviders(env: NodeJS.ProcessEnv = process.env): ConfiguredProvider[] {
  const keys = collectAiKeys(env);
  const result: ConfiguredProvider[] = [];
  for (const p of OPENAI_COMPATIBLE_PROVIDERS) {
    const model = (env[p.modelEnv] || '').trim() || p.defaultModel;
    if (p.id === 'custom') {
      const apiKey = (env[p.keyEnv] || '').trim();
      const baseUrl = (env.CUSTOM_AI_BASE_URL || '').trim().replace(/\/$/, '');
      if (apiKey && baseUrl && model) result.push({ id: p.id, name: p.name, baseUrl, apiKey, model });
      continue;
    }
    // Keys are matched by their format, whatever variable they were saved under.
    keys[p.id as AiKeyKind]?.forEach((apiKey, i) => {
      result.push({ id: i ? `${p.id}${i + 1}` : p.id, name: p.name, baseUrl: p.baseUrl, apiKey, model, extraHeaders: p.extraHeaders });
    });
  }
  return result;
}

export interface ChatRequest {
  source: string;
  systemInstruction: string;
  prompt: string;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  timeoutMs: number;
}

export async function callOpenAICompatible(provider: ConfiguredProvider, request: ChatRequest): Promise<string> {
  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
      ...(provider.extraHeaders || {})
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: 'system', content: request.systemInstruction },
        { role: 'user', content: request.prompt }
      ],
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.topP !== undefined ? { top_p: request.topP } : {}),
      max_tokens: request.maxOutputTokens ?? 600
    }),
    signal: AbortSignal.timeout(request.timeoutMs)
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error?.message || data?.message || res.statusText;
    const error: any = new Error(`${res.status} ${String(message).slice(0, 140)}`);
    error.status = res.status;
    throw error;
  }
  const text = data?.choices?.[0]?.message?.content;
  return typeof text === 'string' ? text.trim() : '';
}

/** Tries each configured provider in order; returns null when none answered. */
export async function generateWithFallbackProviders(
  request: ChatRequest,
  deadline: number,
  failures: string[]
): Promise<{ text: string; model: string } | null> {
  for (const provider of getConfiguredProviders()) {
    const slot = `${provider.id}:${provider.model}`;
    if ((cooldownUntil.get(slot) || 0) > Date.now()) continue;
    const remaining = deadline - Date.now();
    if (remaining < 1500) {
      failures.push('time budget spent');
      break;
    }
    const started = Date.now();
    try {
      const text = await callOpenAICompatible(provider, { ...request, timeoutMs: Math.min(request.timeoutMs, remaining) });
      if (text) {
        serverLog(request.source, failures.length ? 'warn' : 'info',
          `AI ${provider.name} ${provider.model} answered in ${Date.now() - started}ms${failures.length ? ` after: ${failures.join('; ')}` : ''}`);
        return { text, model: `${provider.id}:${provider.model}` };
      }
      failures.push(`${provider.name}: empty answer`);
    } catch (err: any) {
      const status = Number(err?.status) || 0;
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      const cooldown = status === 429 ? 10 * 60 * 1000
        : status === 401 || status === 403 || status === 404 || status === 400 ? 60 * 60 * 1000
        : 60 * 1000;
      cooldownUntil.set(slot, Date.now() + cooldown);
      failures.push(`${provider.name} ${provider.model}: ${isTimeout ? 'timeout' : err?.message || err}`);
    }
  }
  return null;
}

export function resetProviderCooldowns(): void {
  cooldownUntil.clear();
}
