import assert from 'node:assert/strict';
import test from 'node:test';

import { buildBlackjackPrompt } from './blackjackAgent';

test('Blackjack prompt uses the preceding ten messages as context, not as the target', () => {
  const history = Array.from({ length: 12 }, (_, index) => ({
    username: `@user${index}`,
    text: `earlier message ${index}`
  }));
  const prompt = buildBlackjackPrompt(
    'Блэкджек, что по муту?',
    '@admin',
    history
  );

  assert.match(prompt, /earlier message 2/);
  assert.match(prompt, /earlier message 11/);
  assert.doesNotMatch(prompt, /earlier message 1\b/);
  assert.match(prompt, /Текущее обращение от @admin: "Блэкджек, что по муту\?"/);
  assert.match(prompt, /цундере/);
});
