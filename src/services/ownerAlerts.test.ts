import assert from 'node:assert/strict';
import test from 'node:test';

import { buildIncidentText, classifyLoggedError, explainReason, reportIncident, resetIncidentCooldowns, setAlertSender } from './ownerAlerts';

test('explains the real errors from the logs in plain Russian', () => {
  assert.match(explainReason('gemini-2.5-flash key#3: 429 quota exceeded (limit 20); DeepSeek deepseek-chat: 402 Insufficient Balance'),
    /лимит бесплатных запросов.*DeepSeek нет денег/);
  assert.match(explainReason('getMe failed: 401 Unauthorized'), /токен отклонён/);
});

test('incident text says who, what, when and why', () => {
  const text = buildIncidentText('Blackjack', 'ИИ не отвечает', '503 model overloaded', '01.12, 23:41 МСК');
  assert.match(text, /^🛡 Блэкджек: у меня проблема — ИИ не отвечает/);
  assert.match(text, /🕐 01\.12, 23:41 МСК/);
  assert.match(text, /Почему: модели Google перегружены/);
});

test('same problem is sent once per cooldown, falls back to the other bot', async () => {
  resetIncidentCooldowns();
  process.env.OWNER_TELEGRAM_ID = '42';
  const sent: string[] = [];
  setAlertSender(async (bot, chatId) => { sent.push(`${bot}->${chatId}`); return bot === 'Littlepip'; });
  reportIncident('Blackjack', 'ИИ не отвечает', 'timeout');
  reportIncident('Blackjack', 'ИИ не отвечает', 'timeout again');
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(sent, ['Blackjack->42', 'Littlepip->42']);
  setAlertSender(null);
  delete process.env.OWNER_TELEGRAM_ID;
});

test('typing-indicator failures do not wake the owner', () => {
  assert.equal(classifyLoggedError('Littlepip', 'Telegram API sendChatAction failed: 400'), null);
  assert.equal(classifyLoggedError('Blackjack', 'All Gemini models failed: …')?.bot, 'Blackjack');
});
