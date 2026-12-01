/**
 * Telegram groups Littlepip has seen messages in. Used to broadcast the "Ядерка"
 * to every group/topic where she is allowed to write. Synced to Firebase together
 * with the other bot state files.
 */
import fs from 'fs';
import path from 'path';

export const PIP_GROUPS_FILE = '.littlepip_groups.json';
const filePath = () => path.join(process.cwd(), PIP_GROUPS_FILE);

export interface PipGroup {
  chatId: number | string;
  title: string;
  isForum: boolean;
  lastSeenAt: string;
}

function load(): Record<string, PipGroup> {
  try {
    if (fs.existsSync(filePath())) return JSON.parse(fs.readFileSync(filePath(), 'utf-8'));
  } catch (_) {}
  return {};
}

export function rememberPipGroup(chat: { id: number | string; type?: string; title?: string; is_forum?: boolean }): void {
  if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return;
  const groups = load();
  const key = String(chat.id);
  const prev = groups[key];
  const next: PipGroup = { chatId: chat.id, title: chat.title || prev?.title || key, isForum: Boolean(chat.is_forum ?? prev?.isForum), lastSeenAt: new Date().toISOString() };
  // Write at most once a minute per group to avoid hammering the disk.
  if (prev && prev.title === next.title && prev.isForum === next.isForum && Date.now() - Date.parse(prev.lastSeenAt) < 60000) return;
  groups[key] = next;
  try { fs.writeFileSync(filePath(), JSON.stringify(groups, null, 2), 'utf-8'); } catch (_) {}
}

export function getPipGroups(): PipGroup[] {
  return Object.values(load());
}

export interface NukeTarget { chatId: number | string; threadId?: number }

/**
 * Where the nuke goes: every known group; in forum groups every numeric topic with
 * read_write permission plus the General topic if 'root' is read_write.
 */
export function planNukeTargets(
  groups: PipGroup[],
  topics: Record<string, { threadId: string | number; permission: string; enabled?: boolean }>,
  extraChatId?: string,
  limit = 15
): NukeTarget[] {
  const targets: NukeTarget[] = [];
  const writable = Object.values(topics || {}).filter(t => t.enabled !== false && t.permission === 'read_write');
  const rootWritable = writable.some(t => String(t.threadId) === 'root') || !topics?.root;
  const numericTopics = writable.map(t => String(t.threadId)).filter(id => /^\d+$/.test(id)).map(Number);

  const allGroups = [...groups];
  if (extraChatId && !allGroups.some(g => String(g.chatId) === String(extraChatId))) {
    allGroups.push({ chatId: extraChatId, title: extraChatId, isForum: false, lastSeenAt: '' });
  }
  for (const g of allGroups) {
    if (!g.isForum) {
      targets.push({ chatId: g.chatId });
      continue;
    }
    if (rootWritable) targets.push({ chatId: g.chatId });
    for (const threadId of numericTopics) targets.push({ chatId: g.chatId, threadId });
  }
  return targets.slice(0, limit);
}
