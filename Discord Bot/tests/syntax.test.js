const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { SRC } = require('./helpers');

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []));
}

test('every .js file (bot and dashboard pages) has no syntax errors', () => {
  const all = files(SRC);
  assert.ok(all.length > 50);
  for (const f of all) execFileSync(process.execPath, ['--check', f]);
});

test('every bot file loads', () => {
  for (const f of files(SRC).filter((x) => !x.includes(`${path.sep}dashboard${path.sep}`))) require(f);
});
