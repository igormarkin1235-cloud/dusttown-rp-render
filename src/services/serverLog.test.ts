import assert from 'node:assert/strict';
import test from 'node:test';

import { describeTelegramUpdate, redactSecrets } from './serverLog';

test('redacts Telegram tokens and Google API keys from log lines', () => {
  const line = redactSecrets('bot1234567890:AAFakeFakeFakeFakeFakeFakeFakeFake12 key AQ.FakeFakeFakeFakeFakeFake123 and AIzaFakeFakeFakeFakeFakeFakeFakeFake123');
  assert.equal(line, 'bot<redacted> key <redacted> and <redacted>');
});

test('summarises a private text message update', () => {
  const summary = describeTelegramUpdate({
    update_id: 7,
    message: { text: '/pip_start', from: { id: 42, username: 'tester' }, chat: { id: 42, type: 'private' } }
  });
  assert.equal(summary, 'update 7 message from @tester (id 42) in private 42 text="/pip_start"');
});
