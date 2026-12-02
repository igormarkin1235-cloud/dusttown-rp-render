/**
 * Backup of messages from read-only topics.
 *
 * Every message the bots read in a read-only topic is appended to
 * data/topic-archive/<topic>/<YYYY-MM-DD>.jsonl on the server and, in batches once a
 * minute, to Firestore (dusttown/appState/topicArchive/<topic>_<date>), so the archive
 * survives Render restarts. No AI is involved.
 */
import fs from 'fs';
import path from 'path';

export interface ArchivedMessage {
  at: string;
  topicId: string;
  topicTitle: string;
  author: string;
  userId?: string;
  text: string;
}

export type ArchiveSink = (docId: string, meta: { topicId: string; topicTitle: string; date: string }, items: ArchivedMessage[]) => Promise<void>;

const ARCHIVE_DIR = () => path.join(process.cwd(), 'data', 'topic-archive');
const buffer = new Map<string, { meta: { topicId: string; topicTitle: string; date: string }; items: ArchivedMessage[] }>();
let sink: ArchiveSink | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'root';

export function archiveTopicMessage(topicId: string | number, topicTitle: string, author: string, text: string, userId?: string | number): ArchivedMessage | null {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const item: ArchivedMessage = {
    at: new Date().toISOString(),
    topicId: String(topicId || 'root'),
    topicTitle: topicTitle || `Топик #${topicId}`,
    author: author || 'Участник',
    ...(userId !== undefined ? { userId: String(userId) } : {}),
    text: clean.slice(0, 4000)
  };
  const date = item.at.slice(0, 10);
  try {
    const dir = path.join(ARCHIVE_DIR(), safe(item.topicId));
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${date}.jsonl`), JSON.stringify(item) + '\n', 'utf-8');
  } catch (_) {}
  const docId = `${safe(item.topicId)}_${date}`;
  const entry = buffer.get(docId) || { meta: { topicId: item.topicId, topicTitle: item.topicTitle, date }, items: [] };
  entry.items.push(item);
  buffer.set(docId, entry);
  return item;
}

export async function flushTopicArchive(): Promise<number> {
  if (!sink || !buffer.size) return 0;
  const batches = [...buffer.entries()];
  buffer.clear();
  let sent = 0;
  for (const [docId, { meta, items }] of batches) {
    try {
      await sink(docId, meta, items);
      sent += items.length;
    } catch (err: any) {
      // Put them back so the next flush retries.
      const again = buffer.get(docId) || { meta, items: [] };
      again.items.unshift(...items);
      buffer.set(docId, again);
      console.warn('[TopicArchive] Firebase backup failed:', err?.message || err);
    }
  }
  return sent;
}

export function startTopicArchiveSync(archiveSink: ArchiveSink, intervalMs = 60000): void {
  sink = archiveSink;
  if (timer) return;
  timer = setInterval(() => { void flushTopicArchive(); }, intervalMs);
  timer.unref?.();
}

/** Last messages of a topic from the local archive (for the admin panel). */
export function readTopicArchive(topicId: string, date = new Date().toISOString().slice(0, 10), limit = 200): ArchivedMessage[] {
  try {
    const file = path.join(ARCHIVE_DIR(), safe(topicId), `${date}.jsonl`);
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf-8').trim().split('\n').slice(-limit).map(line => JSON.parse(line));
  } catch {
    return [];
  }
}
