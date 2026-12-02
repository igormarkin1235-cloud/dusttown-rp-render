import assert from 'node:assert/strict';
import test from 'node:test';

import { allowBotToBotReply, isBot, mentionsBot, resetBotTalk, setBotIdentity } from './botRegistry';

test('bots recognise each other by id or @username', () => {
  setBotIdentity('bj', { id: 9035275391, username: 'Blackjack228l_bot' });
  assert.equal(isBot('bj', { id: 9035275391 }), true);
  assert.equal(isBot('bj', { username: 'blackjack228l_bot' }), true);
  assert.equal(isBot('bj', { id: 1, username: 'someone' }), false);
  assert.equal(mentionsBot('bj', 'Эй, @Blackjack228l_bot, тут мут нужен'), true);
});

test('bot-to-bot talk is capped at two replies per thread in 3 minutes', () => {
  resetBotTalk();
  const t0 = 1_000_000;
  assert.equal(allowBotToBotReply(-1, 5, t0), true);
  assert.equal(allowBotToBotReply(-1, 5, t0 + 1000), true);
  assert.equal(allowBotToBotReply(-1, 5, t0 + 2000), false);
  assert.equal(allowBotToBotReply(-1, 6, t0 + 2000), true, 'other threads are separate');
  assert.equal(allowBotToBotReply(-1, 5, t0 + 4 * 60 * 1000), true, 'window resets');
});
