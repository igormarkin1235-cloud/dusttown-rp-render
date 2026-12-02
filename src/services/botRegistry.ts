/**
 * Who the two bots are (filled in when each one connects to Telegram) and a small
 * guard so they can talk to each other for a couple of messages without looping.
 */
export type BotKey = 'pip' | 'bj';
export interface BotIdentity { id?: number | string; username?: string }

const identities: Record<BotKey, BotIdentity> = { pip: {}, bj: {} };

export function setBotIdentity(bot: BotKey, info: BotIdentity): void {
  identities[bot] = { id: info.id, username: info.username };
}

export function getBotIdentity(bot: BotKey): BotIdentity {
  return identities[bot];
}

/** True when a Telegram user object is the given bot. */
export function isBot(bot: BotKey, user: { id?: number | string; username?: string } | undefined): boolean {
  if (!user) return false;
  const me = identities[bot];
  if (me.id && String(user.id) === String(me.id)) return true;
  return Boolean(me.username && user.username && me.username.toLowerCase() === user.username.toLowerCase());
}

/** True when the text mentions the bot by its @username. */
export function mentionsBot(bot: BotKey, text: string): boolean {
  const u = identities[bot].username;
  return Boolean(u && text.toLowerCase().includes(`@${u.toLowerCase()}`));
}

const BOT_TALK_LIMIT = 2;
const BOT_TALK_WINDOW_MS = 3 * 60 * 1000;
const botTalk = new Map<string, number[]>();

/**
 * One bot may answer the other at most BOT_TALK_LIMIT times per thread in 3 minutes
 * (shared by both bots, so a whole bot↔bot exchange is at most a couple of messages).
 */
export function allowBotToBotReply(chatId: number | string, threadId?: number | string, now = Date.now()): boolean {
  const key = `${chatId}:${threadId ?? 'root'}`;
  const recent = (botTalk.get(key) || []).filter(t => now - t < BOT_TALK_WINDOW_MS);
  if (recent.length >= BOT_TALK_LIMIT) {
    botTalk.set(key, recent);
    return false;
  }
  recent.push(now);
  botTalk.set(key, recent);
  return true;
}

export function resetBotTalk(): void {
  botTalk.clear();
}
