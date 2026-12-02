import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ACTIVITY_CAP, BOND_START, bondTier, evaluateBondMessage, getBond, grantActivityBond, reloadBotBond } from './botBond';

function inTempDir(files: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bond-'));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  const prev = process.cwd();
  process.chdir(dir);
  reloadBotBond();
  return () => { process.chdir(prev); reloadBotBond(); };
}

test('Mini App activity raises both bots, max 6 a day and never above 50', () => {
  const restore = inTempDir();
  try {
    assert.equal(getBond('1', '@a').pip, BOND_START);
    for (let i = 0; i < 10; i++) grantActivityBond('1', '@a', 2);
    const rec = getBond('1', '@a');
    assert.equal(rec.pip, BOND_START + 6);
    assert.equal(rec.bj, BOND_START + 6);
    rec.pip = 49; rec.activityDay = 'yesterday';
    grantActivityBond('1', '@a', 5);
    assert.equal(getBond('1', '@a').pip, ACTIVITY_CAP);
  } finally { restore(); }
});

test('rudeness lowers the stat and leaves a note; chatter elsewhere does not raise it', () => {
  const restore = inTempDir();
  try {
    evaluateBondMessage('bj', '2', '@b', 'привет всем', false);
    assert.equal(getBond('2', '@b').bj, BOND_START);
    evaluateBondMessage('bj', '2', '@b', 'Джеки, ты тупая', true);
    const rec = getBond('2', '@b');
    assert.equal(rec.bj, BOND_START - 8);
    assert.match(rec.notes.at(-1) || '', /нагрубил Блэкджек/);
  } finally { restore(); }
});

test('old -100..100 Pipka scores are carried over to 1..100', () => {
  const restore = inTempDir({ '.littlepip_reputation.json': { '5': { userId: 5, username: '@c', score: 50, strikes: 1, praises: 2, notes: [] } } });
  try {
    assert.equal(getBond('5').pip, 75);
  } finally { restore(); }
});

test('tiers go from cold to flirty', () => {
  assert.equal(bondTier(5).id, 'hostile');
  assert.equal(bondTier(50).id, 'buddy');
  assert.match(bondTier(95).guidance, /флирт/);
});
