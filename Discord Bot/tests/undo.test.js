const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const { UndoStore, UNDO_MS, LOG_UNDO_MS } = require(path.join(SRC, 'features', 'undo.js'));

test('undo is saved, matched to its Bot log entry, and works once', () => {
  const file = path.join(tmpDir('undo'), 'undo.json');
  const u = new UndoStore(file);
  const t = Date.now();
  const id = u.add('discord:1', 'groupban', { userId: 55, name: 'Bob' }, 'ban for @Bob', t);
  const again = new UndoStore(file);
  assert.ok(again.items.get(id), 'kept after a restart');
  assert.equal(again.forLogEntry({ at: t + 2000, action: 'Roblox group: banned', target: '@Bob\nID 55' }).id, id);
  assert.equal(again.forLogEntry({ at: t + 2000, action: 'Roblox game: banned from the game', target: '@Bob\nID 55' }), null, 'a game ban entry is not the group ban');
  assert.equal(again.forLogEntry({ at: t + 2000, action: 'Roblox group: banned', target: '@Sam\nID 66' }), null, 'someone else');
  assert.equal(again.forLogEntry({ at: t + 90_000, action: 'Roblox group: banned', target: 'ID 55' }), null, 'too far apart');
  assert.ok(again.takeForLog(id, t + LOG_UNDO_MS - 1000));
  assert.equal(again.takeForLog(id, t + 1000), null, 'only once');
  assert.equal(again.forLogEntry({ at: t + 2000, action: 'Roblox group: banned', target: 'ID 55' }), null, 'no button after it was used');
});

test('the message Undo still only works for 5 minutes, for the same person', () => {
  const u = new UndoStore();
  const t = Date.now();
  const id = u.add('amy', 'rank', { userId: 1 }, 'x', t);
  assert.equal(u.take('bob', id, t + 1000), null);
  assert.equal(u.take('amy', id, t + UNDO_MS + 1000), null);
  const id2 = u.add('amy', 'rank', { userId: 1 }, 'x', t);
  assert.ok(u.take('amy', id2, t + 1000));
});
