import assert from 'node:assert/strict';
import test from 'node:test';

import { handleBlackjackMessage, hasPendingBlackjackReason, parseModerationIntent } from './blackjackAgent';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'CEREBRAS_API_KEY', 'OPENROUTER_API_KEY', 'MISTRAL_API_KEY', 'GITHUB_MODELS_TOKEN', 'CUSTOM_AI_API_KEY']) delete process.env[k];

test('mute without a reason asks for one instead of inventing it', () => {
  const intent = parseModerationIntent('Блэкджек выдай мут этому гандону');
  assert.equal(intent.action, 'mute');
  assert.equal(intent.needsReasonPrompt, true);
  assert.equal(parseModerationIntent('Блэкджек замуть @vasya на 15 минут за спам').reason, 'спам');
});

test('admin reply flow: ask reason, then mute with joke and info card', async () => {
  const base = { senderUsername: '@sheriff', senderId: '111', isSenderAdmin: true, chatId: -100500, topicId: null };
  const ask = await handleBlackjackMessage({ ...base, text: 'Блэкджек выдай мут этому гандону', replyTargetUserId: 222, replyTargetUsername: '@bad_boy' });
  assert.equal(ask.actionTaken, 'ask_reason');
  assert.match(ask.replyText, /@bad_boy/);
  assert.equal(hasPendingBlackjackReason(-100500, '111'), true);

  const done = await handleBlackjackMessage({ ...base, text: 'за спам стикерами' });
  assert.equal(done.actionTaken, 'mute');
  assert.equal(done.targetUserId, 222);
  assert.match(done.replyText, /МУТ ВЫДАН/);
  assert.match(done.replyText, /Нарушитель: @bad_boy/);
  assert.match(done.replyText, /Выдал: @sheriff/);
  assert.match(done.replyText, /Причина: спам стикерами/);
  assert.match(done.replyText, /МСК/);
  assert.equal(hasPendingBlackjackReason(-100500, '111'), false);
});

test('admin can cancel a pending mute', async () => {
  const base = { senderUsername: '@sheriff', senderId: '333', isSenderAdmin: true, chatId: -100501, topicId: null };
  await handleBlackjackMessage({ ...base, text: 'Блэкджек замуть его', replyTargetUserId: 444, replyTargetUsername: '@lucky' });
  const cancel = await handleBlackjackMessage({ ...base, text: 'отмена' });
  assert.equal(cancel.actionTaken, undefined);
  assert.match(cancel.replyText, /Отбой/);
});

test('Blackjack remembers new topics with their real names', async () => {
  const { registerBlackjackTopic, loadBlackjackConfig } = await import('./blackjackConfig');
  registerBlackjackTopic('987654', undefined);
  assert.equal(loadBlackjackConfig().topics?.['987654']?.title, 'Топик #987654');
  registerBlackjackTopic('987654', 'Таверна');
  const t = loadBlackjackConfig().topics?.['987654'];
  assert.equal(t?.title, 'Таверна');
  assert.equal(t?.permission, 'read_write');
});
