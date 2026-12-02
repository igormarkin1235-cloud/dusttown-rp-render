import assert from 'node:assert/strict';
import test from 'node:test';

import { COSMETICS, COSMETIC_TABS, FREE_COSMETIC_IDS, RARITY_INFO, hasLegendaryEquipped, isCosmeticOwned } from './cosmetics';

test('5 tabs × 20 items, 8/6/4/2 by rarity', () => {
  for (const t of COSMETIC_TABS) {
    const list = COSMETICS.filter(c => c.tab === t.id);
    assert.equal(list.length, 20, t.id);
    const count = (r: string) => list.filter(c => c.rarity === r).length;
    assert.deepEqual([count('common'), count('rare'), count('epic'), count('legendary')], [8, 6, 4, 2], t.id);
  }
  assert.equal(new Set(COSMETICS.map(c => c.id)).size, 100);
});

test('rarity has real rules: two free per tab, legendary cannot be bought', () => {
  assert.equal(FREE_COSMETIC_IDS.size, 10);
  assert.equal(RARITY_INFO.legendary.price, null);
  const leg = COSMETICS.find(c => c.rarity === 'legendary')!;
  assert.equal(isCosmeticOwned({ unlockedTextColors: [] }, leg), false);
  assert.equal(hasLegendaryEquipped({ activeTextColor: leg.tab === 'text' ? leg.value : undefined, activeAvatarFrame: leg.tab === 'frame' ? leg.id : undefined }), true);
  assert.equal(hasLegendaryEquipped({ activeTextColor: 'cos-text-01' }), false);
});
