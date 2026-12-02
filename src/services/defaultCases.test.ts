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

test('seeding keeps admin-made cases and replaces old default cases once', () => {
  const data: any = { cases: [{ id: 'mine' }, { id: 'case_default_army', dropItemIds: ['old_item'] }], caseItems: [{ id: 'old_item' }, { id: 'admin_item' }], defaultCasesSeeded: true };
  assert.equal(seedDefaultCases(data), true);
  assert.equal(data.cases[0].id, 'mine');
  assert.equal(data.cases.length, 4);
  assert.ok(!data.caseItems.some((i: any) => i.id === 'old_item'));
  assert.ok(data.caseItems.some((i: any) => i.id === 'admin_item'));
  assert.equal(seedDefaultCases(data), false);
});

test('legendaries only in the Reliquary', () => {
  const { cases, caseItems } = buildDefaultCases();
  const rarityOf = (id: string) => caseItems.find(i => i.id === id)?.rarity;
  assert.ok(!cases[0].dropItemIds.some(id => rarityOf(id) === 'legendary'));
  assert.ok(!cases[1].dropItemIds.some(id => rarityOf(id) === 'legendary'));
  assert.equal(cases[2].dropItemIds.filter(id => rarityOf(id) === 'legendary').length, 10);
});
