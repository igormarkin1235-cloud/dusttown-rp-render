import { collectAiKeys } from './aiKeys';

/**
 * Console logging for Render logs. Every bot event shown in the Mini App panel
 * is mirrored here so it is visible in the Render dashboard / API logs too.
 * Secrets (Telegram bot tokens, Google API keys) are always redacted.
 */

const SECRET_PATTERNS: RegExp[] = [
  /\d{6,}:[A-Za-z0-9_-]{30,}/g, // Telegram bot token
  /AIza[0-9A-Za-z_-]{30,}/g, // Google API key (classic)
  /AQ\.[0-9A-Za-z_.-]{20,}/g, // Google API key (new format)
  /[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{25,}/g, // Discord bot token
  /\b(?:gsk|csk|sk-or-v1|sk|ghp|github_pat)[-_][A-Za-z0-9_-]{20,}/g // Groq, Cerebras, OpenRouter, OpenAI-style, GitHub tokens
];

export function redactSecrets(text: string): string {
  let out = String(text ?? '');
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '<redacted>');
  return out;
}

export type ServerLogLevel = 'info' | 'message' | 'action' | 'error' | 'warn';

let errorHook: ((source: string, text: string) => void) | null = null;
let inErrorHook = false;

/** Called for every error line (used to alert the owner in Telegram). */
export function setErrorHook(fn: ((source: string, text: string) => void) | null): void {
  errorHook = fn;
}

export function serverLog(source: string, level: ServerLogLevel, text: string): void {
  const line = `[${new Date().toISOString()}] [${source}] [${level.toUpperCase()}] ${redactSecrets(text)}`;
  if (level === 'error' && errorHook && !inErrorHook) {
    inErrorHook = true;
    try { errorHook(source, redactSecrets(text)); } catch (_) {} finally { inErrorHook = false; }
  }
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function shorten(value: unknown, max = 300): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** One-line summary of an incoming Telegram update (no secrets). */
export function describeTelegramUpdate(update: any): string {
  const msg = update?.message || update?.edited_message || update?.channel_post;
  const cb = update?.callback_query;
  const source = msg || cb?.message;
  const from = msg?.from || cb?.from;
  const chat = source?.chat;
  const kind = msg ? (update.edited_message ? 'edited_message' : 'message') : cb ? 'callback_query' : Object.keys(update || {}).filter(k => k !== 'update_id').join(',') || 'unknown';
  const who = from ? `${from.username ? '@' + from.username : from.first_name || 'user'} (id ${from.id})` : 'unknown';
  const where = chat ? `${chat.type} ${chat.id}${chat.title ? ` "${shorten(chat.title, 60)}"` : ''}` : 'no chat';
  const topic = source?.message_thread_id ? ` topic ${source.message_thread_id}` : '';
  const content = cb ? `data="${shorten(cb.data, 100)}"` : msg?.text || msg?.caption ? `text="${shorten(msg.text || msg.caption)}"` : msg ? `[${['photo', 'sticker', 'video', 'animation', 'voice', 'document', 'new_chat_members', 'left_chat_member'].find(k => msg[k]) || 'other'}]` : '';
  return `update ${update?.update_id} ${kind} from ${who} in ${where}${topic} ${content}`.trim();
}

/** Logs which relevant env vars are present (never their values). */
export function logEnvironmentSummary(): void {
  const names = [
    'NODE_ENV', 'RENDER', 'TELEGRAM_BOT_TOKEN', 'BLACKJACK_TELEGRAM_BOT_TOKEN', 'BOT_CONTROL_ADMIN_IDS',
    'TELEGRAM_GROUP_ID', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'CEREBRAS_API_KEY',
    'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'MISTRAL_API_KEY', 'GITHUB_MODELS_TOKEN', 'CUSTOM_AI_API_KEY', 'YOUTUBE_API_KEY',
    'FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_STORAGE_BUCKET', 'APP_URL', 'MINI_APP_URL', 'DISCORD_BOT_TOKEN', 'DISCORD_TOKEN', 'PIPKA_DISCORD_TOKEN', 'DISABLE_TELEGRAM_POLLING'
  ];
  const summary: string[] = names.map(name => {
    const value = process.env[name];
    if (!value) return `${name}=missing`;
    if (/TOKEN|KEY|JSON/.test(name)) {
      const trimmed = value.trim();
      const warn = trimmed !== value ? ' (has spaces/newlines!)' : /^["']|["']$/.test(trimmed) ? ' (has quotes!)' : '';
      return `${name}=set(len ${value.length})${warn}`;
    }
    return `${name}=${shorten(value, 80)}`;
  });
  try {
    // Which AI each key really belongs to, detected by key format (values never logged).
    const kinds = collectAiKeys();
    summary.push('AI keys detected: ' + Object.entries(kinds).filter(([, v]: any) => v.length).map(([k, v]: any) => `${k}×${v.length}`).join(', '));
  } catch (_) {}
  serverLog('Env', 'info', summary.join(' | '));
}
