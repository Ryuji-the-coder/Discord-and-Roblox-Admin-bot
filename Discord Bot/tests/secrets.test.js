const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const S = require(path.join(SRC, 'features', 'secrets.js'));

test('settings.txt, saved copies and the data folder are made private', { skip: process.platform === 'win32' }, () => {
  const root = tmpDir('secrets');
  fs.writeFileSync(path.join(root, 'settings.txt'), 'DISCORD_TOKEN=x\n', { mode: 0o644 });
  fs.mkdirSync(path.join(root, 'data'), { mode: 0o755 });
  fs.mkdirSync(path.join(root, 'backups'), { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'backups', 'settings-2026.txt'), 'x', { mode: 0o644 });
  assert.equal(S.status(path.join(root, 'settings.txt')), 'shared');
  const r = S.protect(root);
  assert.equal(r.settings, 'private');
  assert.equal(fs.statSync(path.join(root, 'settings.txt')).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(root, 'data')).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(root, 'backups', 'settings-2026.txt')).mode & 0o777, 0o600);
});
