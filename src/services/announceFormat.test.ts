import assert from 'node:assert/strict';
import test from 'node:test';

import { formatEventAnnouncement, formatNukeAnnouncement } from './announceFormat';

test('event post is plain text with the key facts and no markdown', () => {
  const text = formatEventAnnouncement({ type: 'planned_rp', title: 'Рейд на Хуффингтон', location: 'Стойло 99', rewardEquivaxes: 50, startTime: '2026-12-05T17:00:00Z', hasGM: true, description: 'Сбор у ворот' });
  assert.match(text, /^🎭 ━━ Р П ━━ 🎭/);
  assert.match(text, /『 Рейд на Хуффингтон 』/);
  assert.match(text, /▸ 💰 Награда: \+50 ℰQ/);
  assert.match(text, /▸ ⏰ Старт: .*20:00 МСК/);
  assert.match(text, /┊ Сбор у ворот/);
  assert.doesNotMatch(text, /\*\*/);
});

test('nuke post carries message, sender and time', () => {
  const text = formatNukeAnnouncement('Всем в бункер!', '@MrWhitePio', '2026-12-02T20:41:00Z');
  assert.match(text, /Я Д Е Р Н А Я/);
  assert.match(text, /『 Всем в бункер! 』/);
  assert.match(text, /📡 Передал: @MrWhitePio/);
  assert.match(text, /23:41 МСК/);
});
