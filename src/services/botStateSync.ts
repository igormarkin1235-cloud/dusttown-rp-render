/**
 * Keeps the bots' local JSON state files (configs, memory, reputation, moderation)
 * in Firestore. Render's free disk is wiped on every deploy and restart, so without
 * this the bots forgot their settings, topics, mutes and memory every time.
 *
 * On boot the files are restored from Firestore before the bots start; afterwards
 * changed files are uploaded every 15 seconds and once more on shutdown.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { serverLog } from './serverLog';

export const BOT_STATE_FILES = [
  '.littlepip_config.json',
  '.littlepip_state.json',
  '.littlepip_memory.json',
  '.littlepip_reputation.json',
  '.littlepip_groups.json',
  '.bot_owner.json',
  '.bot_bond.json',
  '.web_auth.json',
  '.discord_channels.json',
  '.blackjack_config.json',
  '.blackjack_memory.json',
  '.blackjack_moderation.json',
  '.blackjack_reputation.json'
];

const MAX_DOC_BYTES = 900 * 1024; // Firestore document limit is 1 MiB

interface BotFilesCollection {
  doc(id: string): {
    get(): Promise<{ exists: boolean; data(): any }>;
    set(data: any, options?: any): Promise<any>;
  };
}

function docId(fileName: string): string {
  return fileName.replace(/^\./, '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function hashOf(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export class BotStateSync {
  private lastHashes = new Map<string, string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly collection: BotFilesCollection,
    private readonly dir = process.cwd(),
    private readonly files = BOT_STATE_FILES
  ) {}

  async restore(): Promise<number> {
    let restored = 0;
    for (const file of this.files) {
      try {
        const snap = await this.collection.doc(docId(file)).get();
        const content = snap.exists ? snap.data()?.content : null;
        if (typeof content !== 'string' || !content.trim()) continue;
        JSON.parse(content); // never write a broken file over a good one
        fs.writeFileSync(path.join(this.dir, file), content, 'utf-8');
        this.lastHashes.set(file, hashOf(content));
        restored++;
      } catch (err: any) {
        serverLog('BotState', 'warn', `Could not restore ${file}: ${err.message}`);
      }
    }
    serverLog('BotState', 'info', `Restored ${restored}/${this.files.length} bot state files from Firebase`);
    return restored;
  }

  async flush(): Promise<number> {
    if (this.flushing) await this.flushing;
    let uploaded = 0;
    this.flushing = (async () => {
      for (const file of this.files) {
        const fullPath = path.join(this.dir, file);
        if (!fs.existsSync(fullPath)) continue;
        try {
          const content = fs.readFileSync(fullPath, 'utf-8');
          const hash = hashOf(content);
          if (this.lastHashes.get(file) === hash) continue;
          if (Buffer.byteLength(content) > MAX_DOC_BYTES) {
            serverLog('BotState', 'warn', `${file} is too large for Firestore (${Buffer.byteLength(content)} bytes), skipped`);
            continue;
          }
          JSON.parse(content);
          await this.collection.doc(docId(file)).set({ fileName: file, content, updatedAt: new Date().toISOString() });
          this.lastHashes.set(file, hash);
          uploaded++;
        } catch (err: any) {
          serverLog('BotState', 'warn', `Could not upload ${file}: ${err.message}`);
        }
      }
    })();
    await this.flushing;
    this.flushing = null;
    return uploaded;
  }

  start(intervalMs = 15000): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.flush(); }, intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
