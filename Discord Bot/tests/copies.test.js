const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, SRC } = require('./helpers');
const C = require(path.join(SRC, 'features', 'copies.js'));
const J = require(path.join(SRC, 'jsonFile.js'));

test('a second copy running from the same folder is noticed, and old ones are ignored', () => {
  const data = path.join(tmpDir('copies'), 'data');
  const now = Date.now();
  assert.deepEqual(C.beat(data, now, 'mac-1'), []);
  assert.equal(C.beat(data, now + 1000, 'mac-2').length, 1, 'mac-2 sees mac-1');
  assert.equal(C.beat(data, now + 200_000, 'mac-2').length, 0, 'mac-1 stopped beating, so it is ignored');
  C.stop(data, 'mac-2');
  assert.ok(!fs.existsSync(path.join(data, 'copies', 'mac-2.json')));
});

test('folders iCloud syncs are noticed (Mac only)', () => {
  const exists = (p) => p.endsWith('com~apple~CloudDocs/Desktop');
  assert.match(C.icloudReason('/Users/e/Desktop/bot', { home: '/Users/e', platform: 'darwin', exists }), /Desktop folder/);
  assert.equal(C.icloudReason('/Users/e/Documents/bot', { home: '/Users/e', platform: 'darwin', exists }), '', 'Documents not synced here');
  assert.equal(C.icloudReason('/Users/e/bot', { home: '/Users/e', platform: 'darwin', exists }), '');
  assert.match(C.icloudReason('/Users/e/Library/Mobile Documents/com~apple~CloudDocs/bot', { home: '/Users/e', platform: 'darwin', exists }), /iCloud Drive/);
  assert.equal(C.icloudReason('/Users/e/Desktop/bot', { home: '/Users/e', platform: 'linux', exists }), '');
});

test('every save uses its own temporary file', () => {
  const a = J.tempFor('/x/stats.json');
  const b = J.tempFor('/x/stats.json');
  assert.notEqual(a, b);
  assert.match(a, /^\/x\/stats\.json\.\d+-\d+\.tmp$/);
});
