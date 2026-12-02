import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { archiveTopicMessage, flushTopicArchive, readTopicArchive, startTopicArchiveSync } from './topicArchive';

test('read-only topic messages go to a daily file and are batched to the cloud', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
  const prev = process.cwd();
  process.chdir(dir);
  try {
    const sent: Array<{ docId: string; n: number }> = [];
    startTopicArchiveSync(async (docId, _meta, items) => { sent.push({ docId, n: items.length }); }, 10_000_000);
    archiveTopicMessage(42, 'Правила', '@a', 'Не флудить');
    archiveTopicMessage(42, 'Правила', '@b', 'Без спойлеров');
    assert.equal(readTopicArchive('42').length, 2);
    assert.equal(await flushTopicArchive(), 2);
    assert.equal(sent.length, 1);
    assert.match(sent[0].docId, /^42_\d{4}-\d{2}-\d{2}$/);
    assert.equal(await flushTopicArchive(), 0, 'nothing is sent twice');
  } finally {
    process.chdir(prev);
  }
});
