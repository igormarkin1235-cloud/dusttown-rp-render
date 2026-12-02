import assert from 'node:assert/strict';
import test from 'node:test';

import { getDiscordToken, parsePushCommand } from './discordBot';
import { redactSecrets } from './serverLog';

test('push binding commands', () => {
  assert.deepEqual(parsePushCommand('!пипка пуш ядерка'), { action: 'bind', kind: 'nuke' });
  assert.deepEqual(parsePushCommand('!Пипка пуш ивенты'), { action: 'bind', kind: 'events' });
  assert.deepEqual(parsePushCommand('!pip push stop'), { action: 'unbind' });
  assert.deepEqual(parsePushCommand('!пипка пуш'), { action: 'show' });
  assert.equal(parsePushCommand('пипка привет'), null);
});

test('token is read from any of the usual variable names and never logged', () => {
  assert.equal(getDiscordToken({ DISCORD_TOKEN: ' abc ' } as any), 'abc');
  assert.equal(getDiscordToken({} as any), '');
  const fake = 'MTIzNDU2Nzg5MDEyMzQ1Njc4OQ.GhAbCd.' + 'x'.repeat(30);
  assert.equal(redactSecrets(`login ${fake}`), 'login <redacted>');
});
