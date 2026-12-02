/**
 * "Барабан удачи": one free spin every 24 hours.
 *
 * Rarities: common → ℰQ or an everyday colour/background, rare → gradient/shimmer styles,
 * epic → special styles and animated frames, legendary → legendary fonts, backgrounds and
 * frames, RELIC → free lifetime access to the "Пред-релиз" tab (normally bought with ℰQ).
 * Items the player already owns turn into ℰQ so a spin is never wasted.
 */
import {
  EXTRA_BG_COLORS,
  EXTRA_TEXT_COLORS,
  GRADIENT_BG_COLORS,
  GRADIENT_TEXT_COLORS,
  LEGENDARY_BG_COLORS,
  LEGENDARY_TEXT_COLORS,
  PRESET_AVATAR_FRAMES,
  SHIMMER_BG_COLORS,
  SHIMMER_TEXT_COLORS,
  SPECIAL_TEXT_COLORS,
  STANDARD_BG_COLORS,
  STANDARD_TEXT_COLORS
} from './palette';

export type WheelRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'relic';
export type WheelPrizeKind = 'equivaxes' | 'text_color' | 'text_bg' | 'frame' | 'pre_release';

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
const text = (list: any[]): Pool => list.map(c => ({ kind: 'text_color' as const, id: c.id, label: `Цвет ника: ${c.label}`, icon: c.icon || '🎨' }));
const bg = (list: any[]): Pool => list.map(c => ({ kind: 'text_bg' as const, id: c.id, label: `Фон: ${c.label}`, icon: c.icon || '🖼' }));
const frames = (type: string): Pool => PRESET_AVATAR_FRAMES.filter(f => f.type === type).map(f => ({ kind: 'frame' as const, id: f.id, label: `Рамка: ${f.name}`, icon: f.icon }));

export const WHEEL_POOLS: Record<Exclude<WheelRarity, 'relic'>, Pool> = {
  common: [...text([...STANDARD_TEXT_COLORS, ...EXTRA_TEXT_COLORS.filter(c => c.category === 'standard')]), ...bg([...STANDARD_BG_COLORS, ...EXTRA_BG_COLORS.filter(c => c.category === 'standard')])],
  rare: [...text([...SHIMMER_TEXT_COLORS, ...GRADIENT_TEXT_COLORS, ...EXTRA_TEXT_COLORS.filter(c => c.category === 'gradient')]), ...bg([...SHIMMER_BG_COLORS, ...GRADIENT_BG_COLORS])],
  epic: [...text(SPECIAL_TEXT_COLORS), ...bg(EXTRA_BG_COLORS.filter(c => c.category === 'gradient')), ...frames('animated'), ...frames('special')],
  legendary: [...text(LEGENDARY_TEXT_COLORS), ...bg(LEGENDARY_BG_COLORS), ...frames('legendary')]
};

export function rollRarity(rand: () => number = Math.random): WheelRarity {
  const total = WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [rarity, w] of WEIGHTS) {
    if ((r -= w) < 0) return rarity;
  }
  return 'common';
}

function owns(profile: any, kind: WheelPrizeKind, id: string): boolean {
  if (kind === 'text_color') return (profile.unlockedTextColors || []).includes(id);
  if (kind === 'text_bg') return (profile.unlockedTextBgs || []).includes(id);
  if (kind === 'frame') return (profile.unlockedFrames || []).includes(id);
  return false;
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
    const pool = WHEEL_POOLS[rarity];
    const fresh = pool.filter(p => !owns(profile, p.kind, p.id));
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
    const field = prize.kind === 'text_color' ? 'unlockedTextColors' : prize.kind === 'text_bg' ? 'unlockedTextBgs' : 'unlockedFrames';
    profile[field] = Array.from(new Set([...(profile[field] || []), prize.id]));
  }
  profile.lastWheelSpinAt = new Date(now).toISOString();
  profile.wheelHistory = [{ at: profile.lastWheelSpinAt, rarity: prize.rarity, label: prize.label }, ...(profile.wheelHistory || [])].slice(0, 10);

  const candidates = WHEEL_SEGMENTS.map((r, i) => (r === rarity ? i : -1)).filter(i => i >= 0);
  const segmentIndex = candidates[Math.floor(rand() * candidates.length)];
  return { prize, segmentIndex };
}
