/**
 * Incident reports to the owner in Telegram DM.
 *
 * Any error the bots log (AI down, Telegram connection lost, Firebase failing, a crash
 * while handling a message) is turned into a short human-readable message from Pipka or
 * Blackjack: what broke, when (Moscow time) and why. The same problem is reported at
 * most once per 30 minutes so the owner is not spammed.
 *
 * Messages are plain text built here (no AI), so they still arrive when the AI is down.
 */
import fs from 'fs';
import path from 'path';

export type AlertBot = 'Littlepip' | 'Blackjack';
export type AlertSender = (bot: AlertBot, chatId: string, text: string) => Promise<boolean>;

const OWNER_FILE = '.bot_owner.json';
const OWNER_USERNAME = 'mrwhitepio';
const COOLDOWN_MS = 30 * 60 * 1000;

let sender: AlertSender | null = null;
const lastSent = new Map<string, number>();
let cachedOwnerId: string | null = null;

const ownerFilePath = () => path.join(process.cwd(), OWNER_FILE);

export function getOwnerChatId(): string | null {
  if (process.env.OWNER_TELEGRAM_ID) return process.env.OWNER_TELEGRAM_ID.trim();
  if (cachedOwnerId) return cachedOwnerId;
  try {
    if (fs.existsSync(ownerFilePath())) cachedOwnerId = JSON.parse(fs.readFileSync(ownerFilePath(), 'utf-8')).chatId || null;
  } catch (_) {}
  return cachedOwnerId;
}

/** Remember the owner's Telegram id the first time they write to either bot. */
export function rememberOwner(user: { id?: number | string; username?: string } | undefined): void {
  if (!user?.id || (user.username || '').toLowerCase() !== OWNER_USERNAME) return;
  const id = String(user.id);
  if (getOwnerChatId() === id) return;
  cachedOwnerId = id;
  try { fs.writeFileSync(ownerFilePath(), JSON.stringify({ chatId: id, username: user.username }, null, 2), 'utf-8'); } catch (_) {}
}

export function setAlertSender(fn: AlertSender | null): void {
  sender = fn;
}

/** Test helper. */
export function resetIncidentCooldowns(): void {
  lastSent.clear();
}

/** Plain-language reasons for the errors we actually see in the logs. */
export function explainReason(raw: string): string {
  const r = raw.toLowerCase();
  const parts: string[] = [];
  if (/429|quota|resource_exhausted/.test(r)) parts.push('у Gemini закончился лимит бесплатных запросов');
  if (/503|overloaded|high demand/.test(r)) parts.push('модели Google перегружены');
  if (/timeout|timed out|aborted/.test(r)) parts.push('ИИ не ответил вовремя');
  if (/402|insufficient balance/.test(r)) parts.push('на DeepSeek нет денег на балансе');
  if (/no longer available|404/.test(r)) parts.push('модель недоступна для этого ключа');
  if (/401|unauthorized|api key rejected|invalid api key/.test(r)) parts.push('ключ или токен отклонён — проверьте его в Render');
  if (/409|conflict/.test(r)) parts.push('запущена вторая копия бота с тем же токеном');
  if (/fetch failed|econnreset|enotfound|network/.test(r)) parts.push('пропала сеть до сервера');
  if (/firestore|firebase|deadline|permission_denied/.test(r)) parts.push('Firebase не принимает данные');
  if (/не настроен|not configured|не задан|missing/.test(r)) parts.push('в Render не задан нужный ключ');
  return parts.length ? [...new Set(parts)].join('; ') : 'см. техническую строку ниже';
}

function moscowNow(): string {
  return new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' МСК';
}

/** One cooldown per bot and kind of problem: details (models, ids) change from line to line. */
function incidentKey(bot: AlertBot, what: string): string {
  return `${bot}|${what}`;
}

export function buildIncidentText(bot: AlertBot, what: string, raw: string, when = moscowNow()): string {
  const name = bot === 'Blackjack' ? 'Блэкджек' : 'Пипка';
  const icon = bot === 'Blackjack' ? '🛡' : '📻';
  return `${icon} ${name}: у меня проблема — ${what}\n` +
    `🕐 ${when}\n` +
    `❓ Почему: ${explainReason(raw)}\n\n` +
    `Тех. детали: ${raw.replace(/\s+/g, ' ').slice(0, 350)}`;
}

/** Report an incident to the owner (rate-limited, never throws). */
export function reportIncident(bot: AlertBot, what: string, raw: string): void {
  const chatId = getOwnerChatId();
  if (!sender || !chatId) return;
  const key = incidentKey(bot, what);
  const now = Date.now();
  if ((lastSent.get(key) || 0) > now - COOLDOWN_MS) return;
  lastSent.set(key, now);
  const text = buildIncidentText(bot, what, raw);
  const send = sender;
  void (async () => {
    try {
      if (await send(bot, chatId, text)) return;
      // The owner may not have started this bot in DM yet: let the other bot deliver it.
      await send(bot === 'Blackjack' ? 'Littlepip' : 'Blackjack', chatId, text);
    } catch (_) {}
  })();
}

/**
 * Maps an error log line to an incident. Returns null for noise that should not wake
 * the owner (e.g. a single typing indicator that failed).
 */
export function classifyLoggedError(source: string, text: string): { bot: AlertBot; what: string } | null {
  const bot: AlertBot = source === 'Blackjack' ? 'Blackjack' : 'Littlepip';
  if (/sendChatAction/.test(text)) return null;
  if (/All Gemini models failed|AI unavailable/.test(text)) return { bot, what: 'ИИ не отвечает, в чате я пишу «связь потеряна»' };
  if (/Polling loop error|Ошибка ответа Telegram|getUpdates/.test(text)) return { bot, what: 'потеряна связь с Telegram' };
  if (/Polling not started|Ошибка проверки связи/.test(text)) return { bot, what: 'не могу подключиться к Telegram' };
  if (/Handler failed|Ошибка обработки сообщения/.test(text)) return { bot, what: 'упала обработка сообщения' };
  if (/Telegram API .* failed/.test(text)) return { bot, what: 'Telegram не принял моё сообщение' };
  if (source === 'Discord') return { bot: 'Littlepip', what: 'проблема с Пипкой в Discord' };
  if (source === 'Firebase' || /Firebase|Firestore/.test(text)) return { bot: 'Littlepip', what: 'не сохраняются данные в Firebase' };
  if (source === 'Process') return { bot: 'Littlepip', what: 'на сервере необработанная ошибка' };
  return { bot, what: 'ошибка на сервере' };
}
