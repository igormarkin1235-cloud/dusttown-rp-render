/**
 * Finds a meme picture for a short description the AI writes as [MEME: query].
 *
 * Used for Pipka: only her own collection (findLocalMeme). The Derpibooru/Imgflip helpers
 * are kept for possible future use but are not called. The prompt only asks the model for
 * a few words, so this costs almost no AI tokens.
 */
import { loadCatalogMemes } from './littlepipMemes';

export interface FoundMeme {
  /** Local file to upload, or a public URL Telegram downloads itself. */
  filePath?: string;
  url?: string;
  fileName: string;
  source: 'local' | 'derpibooru' | 'imgflip';
  title: string;
}

const USER_AGENT = 'DustTownRP-Bot/1.0 (Telegram community bot)';
const cache = new Map<string, { at: number; value: FoundMeme[] }>();
const CACHE_MS = 60 * 60 * 1000;
let imgflipTemplates: { at: number; list: Array<{ name: string; url: string }> } | null = null;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const defaultFetch: Fetcher = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(5000) });

function words(q: string): string[] {
  return q.toLowerCase().replace(/[^a-z0-9а-яё\s'-]+/gi, ' ').split(/\s+/).filter(w => w.length >= 2);
}

function pick<T>(list: T[]): T | undefined {
  return list.length ? list[Math.floor(Math.random() * list.length)] : undefined;
}

export async function searchDerpibooru(query: string, fetcher: Fetcher = defaultFetch): Promise<FoundMeme[]> {
  const terms = words(query).filter(w => /^[a-z0-9'-]+$/.test(w)).slice(0, 4);
  if (!terms.length) return [];
  const attempts = [`safe, meme, ${terms.join(' ')}`, `safe, ${terms.join(', ')}`];
  for (const q of attempts) {
    try {
      const url = `https://derpibooru.org/api/v1/json/search/images?q=${encodeURIComponent(q)}&per_page=20&sf=score&sd=desc`;
      const res = await fetcher(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
      if (!res.ok) continue;
      const data: any = await res.json();
      const images = (data?.images || []).filter((i: any) =>
        /image\/(jpeg|png)/.test(i?.mime_type || '') && (i?.representations?.medium || i?.representations?.large) &&
        Array.isArray(i?.tags) && i.tags.includes('safe'));
      if (images.length) {
        return images.map((i: any) => ({
          url: i.representations.medium || i.representations.large,
          fileName: `derpibooru-${i.id}.${i.mime_type === 'image/png' ? 'png' : 'jpg'}`,
          source: 'derpibooru' as const,
          title: `derpibooru #${i.id}`
        }));
      }
    } catch (_) {}
  }
  return [];
}

export async function searchImgflip(query: string, fetcher: Fetcher = defaultFetch): Promise<FoundMeme[]> {
  try {
    if (!imgflipTemplates || Date.now() - imgflipTemplates.at > 24 * CACHE_MS) {
      const res = await fetcher('https://api.imgflip.com/get_memes', { headers: { 'User-Agent': USER_AGENT } });
      const data: any = await res.json();
      if (!data?.success) return [];
      imgflipTemplates = { at: Date.now(), list: data.data.memes.map((m: any) => ({ name: String(m.name), url: String(m.url) })) };
    }
    const q = words(query);
    const scored = imgflipTemplates.list
      .map(m => ({ m, score: q.filter(w => m.name.toLowerCase().includes(w)).length }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map(({ m }) => ({ url: m.url, fileName: `${m.name}.jpg`, source: 'imgflip' as const, title: m.name }));
  } catch (_) {
    return [];
  }
}

const STOP = new Set(['это', 'как', 'что', 'когда', 'или', 'для', 'про', 'над', 'под', 'мем', 'мема', 'реакция', 'реакцию', 'the', 'and']);
const stem = (w: string) => w.toLowerCase().replace(/ё/g, 'е').slice(0, 5);

/**
 * Pipka's own collection only (assets/littlepip-memes/catalog.json): the words the AI
 * wrote are compared with each meme's caption and description (cheap stemmed overlap).
 */
export function findLocalMeme(query: string, catalog: Array<{ id: string; filePath?: string; name?: string; description?: string }> = [], rand: () => number = Math.random): FoundMeme | null {
  const items = catalog.length ? catalog : Object.values(loadCatalogMemes()).filter((m, i, a) => a.findIndex(x => x.id === m.id) === i);
  const q = words(query).filter(w => w.length >= 3 && !STOP.has(w)).map(stem);
  if (!q.length || !items.length) return null;
  const scored = items
    .filter(m => m.filePath)
    .map(m => {
      const hay = new Set(words(`${m.name || ''} ${m.description || ''}`).filter(w => w.length >= 3).map(stem));
      return { m, score: q.filter(w => hay.has(w)).length };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const best = scored.filter(x => x.score === scored[0].score).slice(0, 4);
  const { m } = best[Math.floor(rand() * best.length)];
  return { filePath: m.filePath, fileName: String(m.filePath).split('/').pop() || 'meme.jpg', source: 'local', title: m.name || m.id };
}

/** A random picture from the collection (when a meme is asked for but nothing matched). */
export function randomLocalMeme(rand: () => number = Math.random): FoundMeme | null {
  const items = Object.values(loadCatalogMemes()).filter((m, i, a) => m.filePath && a.findIndex(x => x.id === m.id) === i);
  if (!items.length) return null;
  const m = items[Math.floor(rand() * items.length)];
  return { filePath: m.filePath, fileName: String(m.filePath).split('/').pop() || 'meme.jpg', source: 'local', title: m.name };
}

export async function findMemeForQuery(query: string): Promise<FoundMeme | null> {
  return findLocalMeme(query);
}

/** Pulls [MEME: query] out of a reply. */
export function extractMemeQuery(text: string): { cleanText: string; query?: string } {
  const match = text.match(/\[MEME:\s*([^\]]{1,80})\]/i);
  if (!match) return { cleanText: text };
  return { cleanText: text.replace(match[0], '').replace(/\s{2,}/g, ' ').trim(), query: match[1].trim() };
}
