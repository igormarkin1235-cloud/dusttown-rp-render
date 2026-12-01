/**
 * Collects every AI key from Render env and sorts them by their format, so it does not
 * matter which variable a key was pasted into (e.g. a DeepSeek key in OPENROUTER_API_KEY
 * or a Gemini key in GROQ_API_KEY).
 */
export type AiKeyKind = 'gemini' | 'groq' | 'openrouter' | 'cerebras' | 'deepseek' | 'github' | 'mistral' | 'unknown';

const AI_KEY_VARS = [
  'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'CEREBRAS_API_KEY',
  'OPENROUTER_API_KEY', 'MISTRAL_API_KEY', 'DEEPSEEK_API_KEY', 'GITHUB_MODELS_TOKEN', 'AI_API_KEYS'
];

export function classifyAiKey(key: string, varName = ''): AiKeyKind {
  const k = key.trim();
  if (/^(AIza|AQ\.)/.test(k)) return 'gemini';
  if (/^gsk_/.test(k)) return 'groq';
  if (/^sk-or-/.test(k)) return 'openrouter';
  if (/^csk-/.test(k)) return 'cerebras';
  if (/^(ghp_|github_pat_)/.test(k)) return 'github';
  if (/^sk-[A-Za-z0-9]{20,}$/.test(k)) return 'deepseek';
  // No telltale prefix: trust the variable name.
  if (/MISTRAL/.test(varName)) return 'mistral';
  if (/DEEPSEEK/.test(varName)) return 'deepseek';
  if (/GROQ/.test(varName)) return 'groq';
  if (/OPENROUTER/.test(varName)) return 'openrouter';
  if (/CEREBRAS/.test(varName)) return 'cerebras';
  if (/GITHUB/.test(varName)) return 'github';
  if (/GEMINI|GOOGLE/.test(varName)) return 'gemini';
  return 'unknown';
}

/** All keys found in env, grouped by detected kind (deduplicated, in env order). */
export function collectAiKeys(env: NodeJS.ProcessEnv = process.env): Record<AiKeyKind, string[]> {
  const out: Record<AiKeyKind, string[]> = { gemini: [], groq: [], openrouter: [], cerebras: [], deepseek: [], github: [], mistral: [], unknown: [] };
  const seen = new Set<string>();
  for (const name of AI_KEY_VARS) {
    for (const raw of String(env[name] || '').split(',')) {
      const key = raw.trim().replace(/^["']|["']$/g, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out[classifyAiKey(key, name)].push(key);
    }
  }
  return out;
}
