import assert from 'node:assert/strict';
import test from 'node:test';

import { rollRarity, spinWheel, WHEEL_COOLDOWN_MS, WHEEL_POOLS, WHEEL_SEGMENTS } from './dailyWheel';

const seq = (...values: number[]) => { let i = 0; return () => values[i++ % values.length]; };

test('odds: common most of the time, relic at the very end of the range', () => {
  assert.equal(rollRarity(() => 0), 'common');
  assert.equal(rollRarity(() => 0.6), 'rare');
  assert.equal(rollRarity(() => 0.9), 'epic');
  assert.equal(rollRarity(() => 0.97), 'legendary');
  assert.equal(rollRarity(() => 0.995), 'relic');
});

test('relic opens the pre-release tab for free; second relic becomes ℰQ', () => {
  const profile: any = { equivaxes: 0 };
  const first = spinWheel(profile, seq(0.995, 0));
  assert.equal(first.prize.kind, 'pre_release');
  assert.equal(profile.hasVip, true);
  assert.equal(WHEEL_SEGMENTS[first.segmentIndex], 'relic');
  const again = spinWheel(profile, seq(0.995, 0), Date.now() + WHEEL_COOLDOWN_MS + 1);
  assert.equal(again.prize.kind, 'equivaxes');
  assert.equal(profile.equivaxes, 500);
});

test('legendary prize unlocks a legendary item and spins are limited to one a day', () => {
  const profile: any = { equivaxes: 0 };
  const { prize } = spinWheel(profile, seq(0.97, 0, 0));
  assert.equal(prize.rarity, 'legendary');
  assert.ok(WHEEL_POOLS.legendary.some(p => p.id === prize.id));
  assert.ok(['unlockedTextColors', 'unlockedTextBgs', 'unlockedFrames', 'unlockedCardFrames', 'unlockedThemes'].some(f => (profile[f] || []).includes(prize.id)));
  assert.throws(() => spinWheel(profile), /перезаряжается/);
});
