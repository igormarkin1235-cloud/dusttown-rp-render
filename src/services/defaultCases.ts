/**
 * Ready-made cases so the "Кейсы" tab is never empty: three tiers of boxes filled with
 * cosmetics from the palette (the top one holds the new legendary fonts, backgrounds and
 * frames). Seeded once; admins can delete or add their own afterwards.
 */
import { CaseBox, CaseItemDefinition, Rarity } from '../types';
import { COSMETICS, COSMETIC_TABS, CosmeticItem, FREE_COSMETIC_IDS } from './cosmetics';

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

const CASE_TYPE: Record<string, CaseItemDefinition['type']> = {
  text: 'profile_text_color', bg: 'profile_text_bg', frame: 'avatar_frame', card: 'avatar_frame', theme: 'profile_theme'
};

function caseItem(c: CosmeticItem): CaseItemDefinition {
  const tab = COSMETIC_TABS.find(t => t.id === c.tab)!.label;
  return {
    id: `case_${c.id}`,
    name: `${tab}: ${c.name}`,
    photoUrl: caseItemArt(c.icon, c.rarity),
    bgStyle: c.tab === 'bg' ? c.value : '',
    textStyle: c.tab === 'text' ? c.value : '',
    rarity: c.rarity,
    type: CASE_TYPE[c.tab],
    appliedValue: c.id
  };
}

const sellable = (rarity: string) => COSMETICS.filter(c => c.rarity === rarity && !FREE_COSMETIC_IDS.has(c.id));

export function buildDefaultCases(): { cases: CaseBox[]; caseItems: CaseItemDefinition[] } {
  const army = [...sellable('common'), ...sellable('rare').filter((_, i) => i % 3 === 0)].map(caseItem);
  const crystal = [...sellable('rare'), ...sellable('epic')].map(caseItem);
  const reliquary = [...sellable('epic'), ...sellable('legendary')].map(caseItem);
  const cases: CaseBox[] = [
    { id: 'case_default_army', name: 'Армейский ящик', price: 100, description: 'Обычные стили всех видов, иногда — редкий.', skinType: 'supply_crate', animationType: 'shake_burst', dropItemIds: army.map(i => i.id) },
    { id: 'case_default_crystal', name: 'Квантовый кристалл', price: 400, description: 'Редкие и эпические (анимированные) стили.', skinType: 'quantum_crystal', animationType: 'crystal_split', dropItemIds: crystal.map(i => i.id) },
    { id: 'case_default_reliquary', name: 'Реликварий Аликорна', price: 1200, description: 'Эпики и ЛЕГЕНДАРКИ: особые шрифты, живые фоны и рамки. Легендарки больше нигде не продаются.', skinType: 'reliquary', animationType: 'golden_unfold', dropItemIds: reliquary.map(i => i.id) }
  ];
  const seen = new Set<string>();
  const caseItems = [...army, ...crystal, ...reliquary].filter(i => !seen.has(i.id) && seen.add(i.id));
  return { cases, caseItems };
}

export const DEFAULT_CASES_VERSION = 2;

/** Adds the default cases once (keeps anything admins created). Returns true if data changed. */
export function seedDefaultCases(data: any): boolean {
  if (Number(data.defaultCasesVersion || (data.defaultCasesSeeded ? 1 : 0)) >= DEFAULT_CASES_VERSION) return false;
  // Replace the previous default cases (and their items); keep everything admins made.
  const oldDefaults = (Array.isArray(data.cases) ? data.cases : []).filter((c: any) => String(c?.id || '').startsWith('case_default_'));
  const oldItemIds = new Set(oldDefaults.flatMap((c: any) => c.dropItemIds || []));
  const { cases, caseItems } = buildDefaultCases();
  data.cases = [...(data.cases || []).filter((c: any) => !String(c?.id || '').startsWith('case_default_')), ...cases];
  data.caseItems = [...(data.caseItems || []).filter((i: any) => !oldItemIds.has(i?.id) && !caseItems.some(n => n.id === i?.id)), ...caseItems];
  data.defaultCasesSeeded = true;
  data.defaultCasesVersion = DEFAULT_CASES_VERSION;
  return true;
}
