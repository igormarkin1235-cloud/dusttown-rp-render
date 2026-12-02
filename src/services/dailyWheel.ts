/**
 * "Барабан удачи": one free spin every 24 hours.
 *
 * Rarities: common → ℰQ or an everyday colour/background, rare → gradient/shimmer styles,
 * epic → special styles and animated frames, legendary → legendary fonts, backgrounds and
 * frames, RELIC → free lifetime access to the "Пред-релиз" tab (normally bought with ℰQ).
 * Items the player already owns turn into ℰQ so a spin is never wasted.
 */
import { COSMETICS, COSMETIC_TABS, FREE_COSMETIC_IDS, isCosmeticOwned } from './cosmetics';

export type WheelRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'relic';
export type WheelPrizeKind = 'equivaxes' | 'cosmetic' | 'pre_release';

export interface WheelPrize {
  rarity: WheelRarity;
  kind: WheelPrizeKind;
  id?: string;
  amount?: number;
  label: string;
  icon: string;
  convertedFromDuplicate?: boolean;
}

export const WHEEL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Ten segments drawn on the wheel (client uses the same order). */
export const WHEEL_SEGMENTS: WheelRarity[] = ['common', 'rare', 'common', 'epic', 'common', 'legendary', 'common', 'rare', 'common', 'relic'];

const WEIGHTS: Array<[WheelRarity, number]> = [['common', 55], ['rare', 27], ['epic', 13], ['legendary', 4], ['relic', 1]];
const DUPLICATE_EQ: Record<WheelRarity, number> = { common: 25, rare: 60, epic: 120, legendary: 300, relic: 500 };

type Pool = Array<{ kind: WheelPrizeKind; id: string; label: string; icon: string }>;
const pool = (rarity: string): Pool => COSMETICS
  .filter(c => c.rarity === rarity && !FREE_COSMETIC_IDS.has(c.id))
  .map(c => ({ kind: 'cosmetic' as const, id: c.id, label: `${COSMETIC_TABS.find(t => t.id === c.tab)!.label}: ${c.name}`, icon: c.icon }));

/** Prizes come from the customization catalog (src/services/cosmetics.ts). */
export const WHEEL_POOLS: Record<Exclude<WheelRarity, 'relic'>, Pool> = {
  common: pool('common'),
  rare: pool('rare'),
  epic: pool('epic'),
  legendary: pool('legendary')
};

export function rollRarity(rand: () => number = Math.random): WheelRarity {
  const total = WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [rarity, w] of WEIGHTS) {
    if ((r -= w) < 0) return rarity;
  }
  return 'common';
}

function owns(profile: any, id: string): boolean {
  const item = COSMETICS.find(c => c.id === id);
  return item ? isCosmeticOwned({ ...profile, isInfiniteEquivaxes: false, username: '' }, item) : false;
}

export function nextSpinAt(profile: any): number {
  const last = Date.parse(profile?.lastWheelSpinAt || '') || 0;
  return last + WHEEL_COOLDOWN_MS;
}

/** Picks and applies a prize to the profile (mutates it). */
export function spinWheel(profile: any, rand: () => number = Math.random, now = Date.now()): { prize: WheelPrize; segmentIndex: number } {
  if (nextSpinAt(profile) > now) throw new Error('Барабан ещё перезаряжается');
  const rarity = rollRarity(rand);
  let prize: WheelPrize;

  if (rarity === 'relic') {
    prize = profile.hasVip
      ? { rarity, kind: 'equivaxes', amount: DUPLICATE_EQ.relic, label: `РЕЛИКТ! Пред-релиз уже открыт — держи ${DUPLICATE_EQ.relic} ℰQ`, icon: '🏺', convertedFromDuplicate: true }
      : { rarity, kind: 'pre_release', label: 'РЕЛИКТ: бесплатный доступ к вкладке «Пред-релиз» навсегда', icon: '🏺' };
  } else {
    const fresh = WHEEL_POOLS[rarity].filter(p => !owns(profile, p.id));
    if (rarity === 'common' && (rand() < 0.4 || !fresh.length)) {
      const amount = 15 + Math.floor(rand() * 26);
      prize = { rarity, kind: 'equivaxes', amount, label: `${amount} ℰQ`, icon: '💰' };
    } else if (!fresh.length) {
      prize = { rarity, kind: 'equivaxes', amount: DUPLICATE_EQ[rarity], label: `Всё из этой редкости уже есть — ${DUPLICATE_EQ[rarity]} ℰQ`, icon: '💰', convertedFromDuplicate: true };
    } else {
      const item = fresh[Math.floor(rand() * fresh.length)];
      prize = { rarity, ...item };
    }
  }

  // Apply
  if (prize.kind === 'equivaxes') {
    if (!profile.isInfiniteEquivaxes) profile.equivaxes = (profile.equivaxes || 0) + (prize.amount || 0);
  } else if (prize.kind === 'pre_release') {
    profile.hasVip = true;
    profile.preReleaseFromRelic = true;
  } else if (prize.id) {
    const item = COSMETICS.find(c => c.id === prize.id);
    if (item) {
      const field = COSMETIC_TABS.find(t => t.id === item.tab)!.unlockField;
      profile[field] = Array.from(new Set([...(profile[field] || []), item.id]));
    }
  }
  profile.lastWheelSpinAt = new Date(now).toISOString();
  profile.wheelHistory = [{ at: profile.lastWheelSpinAt, rarity: prize.rarity, label: prize.label }, ...(profile.wheelHistory || [])].slice(0, 10);

  const candidates = WHEEL_SEGMENTS.map((r, i) => (r === rarity ? i : -1)).filter(i => i >= 0);
  const segmentIndex = candidates[Math.floor(rand() * candidates.length)];
  return { prize, segmentIndex };
}
