/**
 * Player ↔ bot relationship on a 1–100 scale, kept separately for Pipka and Blackjack.
 *
 * The higher the number, the warmer the bot: more humour, compliments, teasing and (at the
 * top) playful flirting. Activity in the Mini App can raise it only up to 50 — above that a
 * player has to earn it by how they talk to the bot. Rudeness, notes about misbehaviour and
 * mutes lower it. Everything is local regex/arithmetics: no AI tokens are spent here.
 */
import fs from 'fs';
import path from 'path';

export type BondBot = 'pip' | 'bj';

export const BOND_MIN = 1;
export const BOND_MAX = 100;
export const BOND_START = 35;
export const ACTIVITY_CAP = 50;
const ACTIVITY_DAILY_MAX = 6;
const NOTES_MAX = 6;

export interface BondRecord {
  userId: string;
  username: string;
  pip: number;
  bj: number;
  strikes: number;
  praises: number;
  notes: string[];
  activityDay?: string;
  activityToday?: number;
  activityTotal?: number;
  updatedAt: string;
}

const BOND_FILE = '.bot_bond.json';
const filePath = () => path.join(process.cwd(), BOND_FILE);
let store: Record<string, BondRecord> | null = null;

const clamp = (n: number) => Math.max(BOND_MIN, Math.min(BOND_MAX, Math.round(n)));
const fromLegacy = (score: number) => clamp((Number(score) + 100) / 2);

function readJson(file: string): any {
  try {
    const p = path.join(process.cwd(), file);
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null;
  } catch {
    return null;
  }
}

/** First run: carry over the old -100..100 scores of both bots. */
function migrateLegacy(): Record<string, BondRecord> {
  const out: Record<string, BondRecord> = {};
  const now = new Date().toISOString();
  const pip = readJson('.littlepip_reputation.json') || {};
  for (const r of Object.values<any>(pip)) {
    if (!r?.userId) continue;
    const id = String(r.userId);
    out[id] = {
      userId: id, username: r.username || id, pip: fromLegacy(r.score ?? 0), bj: BOND_START,
      strikes: r.strikes || 0, praises: r.praises || 0, notes: (r.notes || []).slice(-NOTES_MAX), updatedAt: now
    };
  }
  const bj = readJson('.blackjack_reputation.json') || {};
  for (const r of Object.values<any>(bj)) {
    const id = String(r?.userId || '');
    if (!/^\d+$/.test(id)) continue; // old records keyed by @username cannot be matched reliably
    const rec = out[id] || { userId: id, username: r.username || id, pip: BOND_START, bj: BOND_START, strikes: 0, praises: 0, notes: [], updatedAt: now };
    rec.bj = fromLegacy(r.respectScore ?? 0);
    out[id] = rec;
  }
  return out;
}

function load(): Record<string, BondRecord> {
  if (store) return store;
  const data = readJson(BOND_FILE);
  store = data && typeof data === 'object' ? data : migrateLegacy();
  return store!;
}

function save(): void {
  try { fs.writeFileSync(filePath(), JSON.stringify(store || {}, null, 2), 'utf-8'); } catch (_) {}
}

/** Re-read the file (after it was restored from Firebase on boot). */
export function reloadBotBond(): void {
  store = null;
}

export function getBond(userId: string | number, username = ''): BondRecord {
  const s = load();
  const id = String(userId);
  if (!s[id]) {
    const isOwner = username.toLowerCase().replace('@', '') === 'mrwhitepio';
    s[id] = {
      userId: id, username: username || id, pip: isOwner ? 70 : BOND_START, bj: isOwner ? 70 : BOND_START,
      strikes: 0, praises: 0, notes: [], updatedAt: new Date().toISOString()
    };
  } else if (username) {
    s[id].username = username;
  }
  return s[id];
}

export function addBondNote(rec: BondRecord, note: string): void {
  const line = `${new Date().toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}: ${note}`.slice(0, 140);
  rec.notes = [...(rec.notes || []), line].slice(-NOTES_MAX);
}

export function adjustBond(bot: BondBot | 'both', userId: string | number, username: string, delta: number, reason?: string): BondRecord {
  const rec = getBond(userId, username);
  if (bot === 'pip' || bot === 'both') rec.pip = clamp(rec.pip + delta);
  if (bot === 'bj' || bot === 'both') rec.bj = clamp(rec.bj + delta);
  if (reason) addBondNote(rec, `${delta > 0 ? '+' : ''}${delta} ${reason}`);
  rec.updatedAt = new Date().toISOString();
  save();
  return rec;
}

/**
 * Mini App activity: raises both bots' stat by a little, at most ACTIVITY_DAILY_MAX a day
 * and never above ACTIVITY_CAP. Returns how much was actually added.
 */
export function grantActivityBond(userId: string | number, username: string, points = 1): number {
  const rec = getBond(userId, username);
  const day = new Date().toISOString().slice(0, 10);
  if (rec.activityDay !== day) {
    rec.activityDay = day;
    rec.activityToday = 0;
  }
  const room = ACTIVITY_DAILY_MAX - (rec.activityToday || 0);
  const add = Math.max(0, Math.min(points, room));
  if (!add) return 0;
  let applied = 0;
  for (const bot of ['pip', 'bj'] as const) {
    if (rec[bot] < ACTIVITY_CAP) {
      const next = Math.min(ACTIVITY_CAP, rec[bot] + add);
      applied = Math.max(applied, next - rec[bot]);
      rec[bot] = next;
    }
  }
  rec.activityToday = (rec.activityToday || 0) + add;
  rec.activityTotal = (rec.activityTotal || 0) + add;
  rec.updatedAt = new Date().toISOString();
  save();
  return applied;
}

const PRAISE = /(ты лучшая|молодец|умница|красотка|спасибо|обожаю|милая|люблю тебя|ты классная|радуешь|ты топ|няша|красавица)/iu;
const APOLOGY = /(прости|извини|был не прав|была не права|не обижайся|давай мириться)/iu;
const INSULT = /(дура|тупая|заткнись|пошла нах|иди нах|урод|шлюх|мразь|бесишь|ненавижу тебя|сдохни|тварь|овца)/iu;

/** How a message addressed to a bot changes that bot's stat (no AI involved). */
export function evaluateBondMessage(
  bot: BondBot,
  userId: string | number,
  username: string,
  text: string,
  addressed = true
): { delta: number; record: BondRecord } {
  const rec = getBond(userId, username);
  let delta = 0;
  if (INSULT.test(text)) {
    // Rudeness counts even when it is not aimed at the bot: the bots notice how people behave.
    delta = addressed ? -8 : -3;
    rec.strikes += 1;
    addBondNote(rec, addressed ? `нагрубил${bot === 'bj' ? ' Блэкджек' : ' Пипке'}: «${text.slice(0, 40)}»` : `грубил в чате: «${text.slice(0, 40)}»`);
  } else if (!addressed) {
    return { delta: 0, record: rec };
  } else if (APOLOGY.test(text)) {
    delta = rec[bot] < BOND_START ? 6 : 1;
  } else if (PRAISE.test(text)) {
    delta = 2;
    rec.praises += 1;
  } else if (text.trim().length > 3) {
    delta = rec[bot] < 60 ? 0.5 : 0; // a normal friendly chat slowly builds trust
  }
  if (delta) {
    rec[bot] = Math.max(BOND_MIN, Math.min(BOND_MAX, rec[bot] + delta));
    rec.updatedAt = new Date().toISOString();
    save();
  }
  return { delta, record: rec };
}

export interface BondTier { id: string; title: string; guidance: string }

export function bondTier(score: number): BondTier {
  if (score >= 86) return { id: 'favorite', title: 'Любимчик', guidance: 'обожаешь его: много юмора, комплименты, лёгкий флирт и подкаты к месту, дружеские подколы' };
  if (score >= 66) return { id: 'friend', title: 'Друг', guidance: 'тепло и по-дружески: шутки, подколы, иногда комплимент' };
  if (score >= 46) return { id: 'buddy', title: 'Приятель', guidance: 'дружелюбно и с юмором, но без нежностей' };
  if (score >= 26) return { id: 'neutral', title: 'Знакомый', guidance: 'нейтрально, вежливо, по делу, немного иронии' };
  if (score >= 11) return { id: 'wary', title: 'Под подозрением', guidance: 'прохладно и сдержанно, без шуток в его пользу, держи дистанцию' };
  return { id: 'hostile', title: 'Чёрный список', guidance: 'холодно и коротко, не помогай лишний раз, можешь осадить' };
}

/** Compact prompt block (~2 lines) so the stat costs very few tokens. */
export function formatBondPrompt(bot: BondBot, userId: string | number, username: string): string {
  const rec = getBond(userId, username);
  const score = Math.round(rec[bot]);
  const tier = bondTier(score);
  const notes = (rec.notes || []).slice(-3).join('; ');
  return `Отношение к ${username}: ${score}/100 (${tier.title}) — ${tier.guidance}.${notes ? ` Заметки: ${notes}.` : ''}`;
}

export function getAllBonds(): BondRecord[] {
  return Object.values(load()).sort((a, b) => (b.pip + b.bj) - (a.pip + a.bj));
}
