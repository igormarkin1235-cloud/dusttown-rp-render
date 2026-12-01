import assert from 'node:assert/strict';
import test from 'node:test';

import { planNukeTargets } from './pipGroups';

test('nuke goes to General and every writable topic of a forum group', () => {
  const targets = planNukeTargets(
    [{ chatId: -100123, title: 'DustTown', isForum: true, lastSeenAt: '' }],
    {
      root: { threadId: 'root', permission: 'read_write' },
      '11418': { threadId: '11418', permission: 'read_write' },
      '5': { threadId: '5', permission: 'read_only' },
      '492': { threadId: '492', permission: 'blocked' },
      tavern: { threadId: 'tavern', permission: 'read_write' }
    }
  );
  assert.deepEqual(targets, [{ chatId: -100123 }, { chatId: -100123, threadId: 11418 }]);
});

test('plain groups and TELEGRAM_GROUP_ID get one message each', () => {
  const targets = planNukeTargets([{ chatId: -5, title: 'g', isForum: false, lastSeenAt: '' }], {}, '-777');
  assert.deepEqual(targets, [{ chatId: -5 }, { chatId: '-777' }]);
});
