import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';

import { verifyTelegramWebAppInitData } from './telegramWebAppAuth';

function signInitData(fields: Record<string, string>, botToken: string): string {
  const dataCheckString = Object.entries(fields)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

test('accepts fresh Telegram WebApp data signed by the configured bot token', () => {
  const now = 1_800_000_000;
  const initData = signInitData({
    auth_date: String(now),
    user: JSON.stringify({ id: 12345, username: 'admin' })
  }, 'test-bot-token');

  assert.deepEqual(verifyTelegramWebAppInitData(initData, 'test-bot-token', now), {
    id: 12345,
    username: 'admin'
  });
});

test('rejects tampered, expired, and incorrectly signed Telegram WebApp data', () => {
  const now = 1_800_000_000;
  const fields = {
    auth_date: String(now),
    user: JSON.stringify({ id: 12345, username: 'admin' })
  };
  const signed = signInitData(fields, 'test-bot-token');

  assert.equal(verifyTelegramWebAppInitData(signed.replace('auth_date=1800000000', 'auth_date=1800000001'), 'test-bot-token', now), null);
  assert.equal(verifyTelegramWebAppInitData(signed, 'wrong-token', now), null);
  assert.equal(verifyTelegramWebAppInitData(signInitData({ ...fields, auth_date: String(now - 86401) }, 'test-bot-token'), 'test-bot-token', now), null);
});
