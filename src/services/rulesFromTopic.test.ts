import assert from 'node:assert/strict';
import test from 'node:test';

import { extractRule } from './littlepipAgent';

const RULES = `📜 Правила чата
1. Уважайте друг друга.
2. Без спама и флуда.
Сюда же реклама.
10) Новое правило: никаких спойлеров к сюжету без тега.
11. Админы всегда правы.`;

test('finds rule 10 with its own lines only', () => {
  assert.equal(extractRule(RULES, 10), '10) Новое правило: никаких спойлеров к сюжету без тега.');
  assert.equal(extractRule(RULES, 2), '2. Без спама и флуда.\nСюда же реклама.');
  assert.equal(extractRule(RULES, 12), null);
});

test('app questions are recognised, small talk is not (no extra tokens for chatter)', async () => {
  const { isAppQuestion } = await import('./littlepipAgent');
  for (const q of ['Пипка, дай ссылку на приложение', 'какие сейчас ивенты?', 'как получить реликт', 'сколько у меня репутации у ботов', 'что в кейсах']) assert.equal(isAppQuestion(q), true, q);
  for (const q of ['Пипка, привет', 'как дела?', 'я тебе кофе принесу']) assert.equal(isAppQuestion(q), false, q);
});
