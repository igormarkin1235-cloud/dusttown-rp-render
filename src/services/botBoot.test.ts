import assert from 'node:assert/strict';
import test from 'node:test';

import { isFatalBotStartError, nextBootRetryDelayMs, startBotWithRetry } from './botBoot';

test('retries temporary network failures until the bot starts', async () => {
  const results = [{ success: false, error: 'fetch failed' }, { success: false, error: 'fetch failed' }, { success: true }];
  const waits: number[] = [];
  const ok = await startBotWithRetry('Test', async () => results.shift(), async ms => { waits.push(ms); });
  assert.equal(ok, true);
  assert.deepEqual(waits, [5000, 10000]);
});

test('stops immediately when Telegram rejects the token', async () => {
  let calls = 0;
  const ok = await startBotWithRetry('Test', async () => { calls++; return { success: false, error: 'Unauthorized' }; }, async () => {});
  assert.equal(ok, false);
  assert.equal(calls, 1);
});

test('classifies errors and caps the retry delay', () => {
  assert.equal(isFatalBotStartError('fetch failed'), false);
  assert.equal(isFatalBotStartError('Токен Telegram для Блэкджек не настроен'), true);
  assert.equal(nextBootRetryDelayMs(10), 120000);
});
