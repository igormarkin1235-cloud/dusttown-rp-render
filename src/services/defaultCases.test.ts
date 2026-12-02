import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDefaultCases, seedDefaultCases } from './defaultCases';

test('three default cases, every drop id exists and the top case has legendaries', () => {
  const { cases, caseItems } = buildDefaultCases();
  assert.equal(cases.length, 3);
  const ids = new Set(caseItems.map(i => i.id));
  for (const c of cases) for (const id of c.dropItemIds) assert.ok(ids.has(id), id);
  const top = cases.find(c => c.id === 'case_default_reliquary')!;
  assert.ok(top.dropItemIds.some(id => caseItems.find(i => i.id === id)?.rarity === 'legendary'));
});

test('seeding happens once and keeps admin-made cases', () => {
  const data: any = { cases: [{ id: 'mine' }], caseItems: [] };
  assert.equal(seedDefaultCases(data), true);
  assert.equal(data.cases[0].id, 'mine');
  assert.equal(data.cases.length, 4);
  assert.equal(seedDefaultCases(data), false);
});
