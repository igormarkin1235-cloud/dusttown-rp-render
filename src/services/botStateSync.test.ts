import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { BotStateSync } from './botStateSync';

function memoryCollection() {
  const docs = new Map<string, any>();
  return {
    docs,
    doc: (id: string) => ({
      get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
      set: async (data: any) => { docs.set(id, data); }
    })
  };
}

test('uploads changed bot files and restores them after the disk is wiped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botstate-'));
  const col = memoryCollection();
  const sync = new BotStateSync(col, dir, ['.a.json', '.b.json']);
  fs.writeFileSync(path.join(dir, '.a.json'), '{"x":1}');
  assert.equal(await sync.flush(), 1);
  assert.equal(await sync.flush(), 0, 'unchanged files are not uploaded again');

  fs.rmSync(path.join(dir, '.a.json'));
  const fresh = new BotStateSync(col, dir, ['.a.json', '.b.json']);
  assert.equal(await fresh.restore(), 1);
  assert.equal(fs.readFileSync(path.join(dir, '.a.json'), 'utf-8'), '{"x":1}');
});

test('never uploads a broken JSON file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botstate-'));
  const col = memoryCollection();
  fs.writeFileSync(path.join(dir, '.a.json'), '{broken');
  assert.equal(await new BotStateSync(col, dir, ['.a.json']).flush(), 0);
  assert.equal(col.docs.size, 0);
});
