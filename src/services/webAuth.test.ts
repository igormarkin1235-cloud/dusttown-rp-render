import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { checkOrClaim, createSession, findProfileForLogin, isValidPassword, reloadWebAuth, resetProfilePassword, resolveSession, revokeSession } from './webAuth';

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-'));
  const prev = process.cwd();
  process.chdir(dir);
  reloadWebAuth();
  return () => { process.chdir(prev); reloadWebAuth(); };
}

test('old profile is claimed by Telegram username, then protected by the password', () => {
  const restore = tmp();
  try {
    const profiles = [{ id: 'tg_user_1', username: '@MrWhitePio' }, { id: 'web_ds_kot', username: 'ds:kot', discordUsername: 'kot' }];
    const mine = findProfileForLogin(profiles, 'telegram', '@mrwhitepio');
    assert.equal(mine.id, 'tg_user_1');
    assert.equal(findProfileForLogin(profiles, 'discord', 'kot').id, 'web_ds_kot');
    assert.equal(findProfileForLogin(profiles, 'telegram', 'kot'), null);

    assert.equal(checkOrClaim('tg_user_1', '12345678'), 'claimed');
    assert.equal(checkOrClaim('tg_user_1', '87654321'), 'wrong_password');
    assert.equal(checkOrClaim('tg_user_1', '12345678'), 'ok');
  } finally { restore(); }
});

test('sessions remember a device and can be revoked; admin reset frees the profile', () => {
  const restore = tmp();
  try {
    checkOrClaim('p1', '11112222');
    const token = createSession('p1', 'Chrome on Android');
    assert.equal(resolveSession(token), 'p1');
    assert.equal(resolveSession('nope'), null);
    revokeSession(token);
    assert.equal(resolveSession(token), null);
    resetProfilePassword('p1');
    assert.equal(checkOrClaim('p1', '33334444'), 'claimed');
    assert.equal(fs.readFileSync('.web_auth.json', 'utf-8').includes('33334444'), false, 'password is stored hashed');
  } finally { restore(); }
});

test('recovery password is exactly 8 digits', () => {
  assert.equal(isValidPassword('12345678'), true);
  assert.equal(isValidPassword('1234567'), false);
  assert.equal(isValidPassword('1234567a'), false);
});
