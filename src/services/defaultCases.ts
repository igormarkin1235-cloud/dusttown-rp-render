/**
 * Ready-made cases so the "Кейсы" tab is never empty: three tiers of boxes filled with
 * cosmetics from the palette (the top one holds the new legendary fonts, backgrounds and
 * frames). Seeded once; admins can delete or add their own afterwards.
 */
import { CaseBox, CaseItemDefinition, Rarity } from '../types';
import {
  EXTRA_BG_COLORS,
  EXTRA_TEXT_COLORS,
  GRADIENT_TEXT_COLORS,
  LEGENDARY_BG_COLORS,
  LEGENDARY_TEXT_COLORS,
  PRESET_AVATAR_FRAMES,
  SHIMMER_BG_COLORS,
  SPECIAL_TEXT_COLORS
} from './palette';

const RARITY_COLORS: Record<Rarity, [string, string]> = {
  common: ['#3f3f46', '#18181b'],
  rare: ['#0284c7', '#0c4a6e'],
  epic: ['#9333ea', '#3b0764'],
  legendary: ['#f59e0b', '#7c2d12']
};

/** Small square artwork: emoji on a rarity gradient (inline SVG, no external files). */
export function caseItemArt(emoji: string, rarity: Rarity): string {
  const [a, b] = RARITY_COLORS[rarity];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><radialGradient id="g" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs><rect width="120" height="120" rx="22" fill="url(#g)"/><rect x="4" y="4" width="112" height="112" rx="19" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="2"/><text x="60" y="64" font-size="54" text-anchor="middle" dominant-baseline="middle">${emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function textItem(c: { id: string; label: string; value: string; icon?: string }, rarity: Rarity): CaseItemDefinition {
  return { id: `case_${c.id}`, name: c.label, photoUrl: caseItemArt(c.icon || '🎨', rarity), bgStyle: '', textStyle: c.value, rarity, type: 'profile_text_color', appliedValue: c.id };
}
function bgItem(c: { id: string; label: string; value: string; icon?: string }, rarity: Rarity): CaseItemDefinition {
  return { id: `case_${c.id}`, name: c.label, photoUrl: caseItemArt(c.icon || '🖼', rarity), bgStyle: c.value, textStyle: '', rarity, type: 'profile_text_bg', appliedValue: c.id };
}
function frameItem(id: string, rarity: Rarity): CaseItemDefinition | null {
  const f = PRESET_AVATAR_FRAMES.find(x => x.id === id);
  return f ? { id: `case_${f.id}`, name: `Рамка: ${f.name}`, photoUrl: caseItemArt(f.icon, rarity), bgStyle: '', textStyle: '', rarity, type: 'avatar_frame', appliedValue: f.id } : null;
}

export function buildDefaultCases(): { cases: CaseBox[]; caseItems: CaseItemDefinition[] } {
  const army = [
    ...EXTRA_TEXT_COLORS.filter(c => c.category === 'standard').map(c => textItem(c, 'common')),
    ...EXTRA_BG_COLORS.filter(c => c.category === 'standard').map(c => bgItem(c, 'common')),
    ...GRADIENT_TEXT_COLORS.slice(0, 2).map(c => textItem(c, 'rare'))
  ];
  const crystal = [
    ...EXTRA_TEXT_COLORS.filter(c => c.category === 'gradient').map(c => textItem(c, 'rare')),
    ...SHIMMER_BG_COLORS.slice(0, 3).map(c => bgItem(c, 'rare')),
    ...EXTRA_BG_COLORS.filter(c => c.category === 'gradient').map(c => bgItem(c, 'epic')),
    ...SPECIAL_TEXT_COLORS.map(c => textItem(c, 'epic'))
  ];
  const animatedFrames = PRESET_AVATAR_FRAMES.filter(f => f.type === 'animated').slice(0, 2).map(f => frameItem(f.id, 'epic')).filter(Boolean) as CaseItemDefinition[];
  const reliquary = [
    ...animatedFrames,
    ...LEGENDARY_TEXT_COLORS.map(c => textItem(c, 'legendary')),
    ...LEGENDARY_BG_COLORS.map(c => bgItem(c, 'legendary')),
    ...(['frame_leg_aurora', 'frame_leg_inferno', 'frame_leg_alicorn'].map(id => frameItem(id, 'legendary')).filter(Boolean) as CaseItemDefinition[])
  ];
  const cases: CaseBox[] = [
    { id: 'case_default_army', name: 'Армейский ящик', price: 100, description: 'Повседневные цвета ника и фоны карточки. Иногда — градиент.', skinType: 'supply_crate', animationType: 'shake_burst', dropItemIds: army.map(i => i.id) },
    { id: 'case_default_crystal', name: 'Квантовый кристалл', price: 300, description: 'Градиенты, мерцающие фоны и особые стили ника.', skinType: 'quantum_crystal', animationType: 'crystal_split', dropItemIds: crystal.map(i => i.id) },
    { id: 'case_default_reliquary', name: 'Реликварий Аликорна', price: 800, description: 'Анимированные рамки и легендарки: особые шрифты, фоны и рамки.', skinType: 'reliquary', animationType: 'golden_unfold', dropItemIds: reliquary.map(i => i.id) }
  ];
  const seen = new Set<string>();
  const caseItems = [...army, ...crystal, ...reliquary].filter(i => !seen.has(i.id) && seen.add(i.id));
  return { cases, caseItems };
}

/** Adds the default cases once (keeps anything admins created). Returns true if data changed. */
export function seedDefaultCases(data: any): boolean {
  if (data.defaultCasesSeeded) return false;
  const { cases, caseItems } = buildDefaultCases();
  data.cases = [...(Array.isArray(data.cases) ? data.cases : []), ...cases.filter(c => !(data.cases || []).some((x: any) => x.id === c.id))];
  data.caseItems = [...(Array.isArray(data.caseItems) ? data.caseItems : []), ...caseItems.filter(c => !(data.caseItems || []).some((x: any) => x.id === c.id))];
  data.defaultCasesSeeded = true;
  return true;
}
