const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, fakeSettings } = require('./helpers');
const { loadConfig } = require(path.join(SRC, 'config.js'));

test('the blank settings file loads once the required lines are filled in', () => {
  const c = loadConfig(fakeSettings());
  assert.equal(c.serverId, '100000000000000001');
  assert.deepEqual(c.extraServerIds, []);
});

test('EXTRA_SERVER_IDS: spaces, duplicates and the main server are ignored', () => {
  const c = loadConfig(fakeSettings({ EXTRA_SERVER_IDS: ' 100000000000000002 , 100000000000000001,100000000000000002' }));
  assert.deepEqual(c.extraServerIds, ['100000000000000002']);
});

test('EXTRA_SERVER_IDS: a name instead of an ID is a clear error', () => {
  assert.throws(() => loadConfig(fakeSettings({ EXTRA_SERVER_IDS: 'HR server' })), /EXTRA_SERVER_IDS: "HR server" is not a server ID/);
});
