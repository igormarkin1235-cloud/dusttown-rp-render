/**
 * Website login for the Mini App (works from Telegram, Discord or a plain browser).
 *
 * A player enters a Telegram or Discord username, a nickname shown in the app, and an
 * 8-digit recovery password. An existing profile (from the Telegram era) is claimed by its
 * username; once claimed it is protected by that password. Each device gets a session
 * token it keeps in localStorage.
 *
 * Secrets never live in the profiles (profiles are sent to every client): password hashes
 * and session hashes are stored in .web_auth.json, which is synced to Firebase like the
 * other bot state files.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';

export type LoginPlatform = 'telegram' | 'discord';

interface AuthRecord {
  passwordHash: string; // scrypt$salt$hash
  sessions: Array<{ hash: string; createdAt: string; lastSeenAt: string; device?: string }>;
  claimedAt: string;
}

const AUTH_FILE = '.web_auth.json';
const MAX_SESSIONS = 8;
let store: Record<string, AuthRecord> | null = null;

const filePath = () => path.join(process.cwd(), AUTH_FILE);

function load(): Record<string, AuthRecord> {
  if (store) return store;
  try {
    store = fs.existsSync(filePath()) ? JSON.parse(fs.readFileSync(filePath(), 'utf-8')) : {};
  } catch {
    store = {};
  }
  return store!;
}

function save(): void {
  try { fs.writeFileSync(filePath(), JSON.stringify(store || {}, null, 2), 'utf-8'); } catch (_) {}
}

export function reloadWebAuth(): void {
  store = null;
}

export function normalizeUsername(raw: string): string {
  return String(raw || '').trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsername(platform: LoginPlatform, name: string): boolean {
  if (platform === 'telegram') return /^[a-z0-9_]{4,32}$/.test(name);
  return /^[a-z0-9_.]{2,32}$/.test(name); // Discord usernames
}

export function isValidPassword(password: string): boolean {
  return /^\d{8}$/.test(String(password || ''));
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export function hasPassword(profileId: string): boolean {
  return Boolean(load()[profileId]?.passwordHash);
}

/**
 * Checks the password for a profile. A profile without a password is claimed with the given
 * one. Returns 'ok' | 'claimed' | 'wrong_password'.
 */
export function checkOrClaim(profileId: string, password: string): 'ok' | 'claimed' | 'wrong_password' {
  const s = load();
  const rec = s[profileId];
  if (rec?.passwordHash) return verifyPassword(password, rec.passwordHash) ? 'ok' : 'wrong_password';
  s[profileId] = { passwordHash: hashPassword(password), sessions: rec?.sessions || [], claimedAt: new Date().toISOString() };
  save();
  return 'claimed';
}

export function createSession(profileId: string, device?: string): string {
  const s = load();
  const rec = s[profileId];
  if (!rec) throw new Error('Профиль не защищён паролем');
  const token = randomBytes(32).toString('hex');
  const now = new Date().toISOString();
  rec.sessions = [{ hash: tokenHash(token), createdAt: now, lastSeenAt: now, device: device?.slice(0, 120) }, ...rec.sessions].slice(0, MAX_SESSIONS);
  save();
  return token;
}

/** Returns the profile id for a session token, or null. */
export function resolveSession(token: string | undefined | null): string | null {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const h = tokenHash(token);
  const s = load();
  for (const [profileId, rec] of Object.entries(s)) {
    const sess = rec.sessions.find(x => x.hash === h);
    if (sess) {
      const today = new Date().toISOString().slice(0, 10);
      if (!sess.lastSeenAt.startsWith(today)) {
        sess.lastSeenAt = new Date().toISOString();
        save();
      }
      return profileId;
    }
  }
  return null;
}

export function revokeSession(token: string): void {
  const h = tokenHash(token);
  const s = load();
  for (const rec of Object.values(s)) rec.sessions = rec.sessions.filter(x => x.hash !== h);
  save();
}

/** Admin action: remove the password so the rightful owner can claim the profile again. */
export function resetProfilePassword(profileId: string): void {
  const s = load();
  delete s[profileId];
  save();
}

/** Finds the existing profile for a login (Telegram username or linked Discord username). */
export function findProfileForLogin(profiles: any[], platform: LoginPlatform, name: string): any | null {
  const n = normalizeUsername(name);
  return profiles.find(p => {
    if (!p) return false;
    if (platform === 'telegram') return normalizeUsername(p.username) === n && !String(p.username || '').startsWith('ds:');
    return normalizeUsername(p.discordUsername) === n;
  }) || null;
}
