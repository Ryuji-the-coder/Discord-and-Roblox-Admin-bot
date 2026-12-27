// v50.1 bug fixes (found by the enhanced bug check).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { SRC, tmpDir } = require('./helpers');

const C = require(path.join(SRC, 'staffplus', 'common.js'));
const G = require(path.join(SRC, 'plus', 'game.js'));
const ukTime = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', hour: '2-digit', minute: '2-digit' });

test('weekly and daily bookings stay at the same UK time when the clocks change', () => {
  // Friday 18:00 before the clocks go forward (Sunday 28 March 2027)
  const first = C.londonWall(2027, 3, 26, 18, 0);
  assert.equal(ukTime(first), 'Fri 18:00');
  const next = G.nextRepeat({ repeat: 'weekly', at: first }, first + 1);
  assert.equal(ukTime(next), 'Fri 18:00', 'still 18:00 after the clocks went forward');
  assert.equal(next - first, 7 * 86_400_000 - 3_600_000, 'the week was an hour shorter');
  // daily 18:00 across the clocks going back (Sunday 31 October 2027)
  let at = C.londonWall(2027, 10, 30, 18, 0);
  for (let i = 0; i < 3; i++) {
    at = G.nextRepeat({ repeat: 'daily', at }, at + 1);
    assert.match(ukTime(at), /18:00$/);
  }
  // the bot was off for a few days: the next one is in the future, at the same time
  const late = G.nextRepeat({ repeat: 'daily', at: C.londonWall(2027, 1, 1, 18, 0) }, C.londonWall(2027, 1, 4, 20, 0));
  assert.equal(new Date(late).toISOString(), '2027-01-05T18:00:00.000Z');
});

test('a damaged data file is kept in data/damaged instead of being lost', () => {
  const { readJson, readRecord } = require(path.join(SRC, 'jsonFile.js'));
  const dir = tmpDir('damaged');
  const file = path.join(dir, 'links.json');
  fs.writeFileSync(file, '{"500": {"robloxId": 1');
  assert.deepEqual(readRecord(file), {});
  const kept = fs.readdirSync(path.join(dir, 'damaged'));
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'damaged', kept[0]), 'utf8'), '{"500": {"robloxId": 1');
  fs.writeFileSync(file, '"just text"');
  assert.deepEqual(readJson(file, { items: [] }), { items: [] }, 'plain text where a record should be');
  fs.writeFileSync(file, '[1, 2]');
  assert.deepEqual(readRecord(file), {}, 'a list where a record should be');
  fs.writeFileSync(file, '{"a": 1}');
  assert.deepEqual(readRecord(file), { a: 1 });
  assert.deepEqual(readRecord(path.join(dir, 'missing.json')), {});
});

test("an update zip can't unpack more than it says (or escape the bot folder)", () => {
  const { readZip } = require(path.join(SRC, 'big', 'unzip.js'));
  const zip = (entries) => {
    const locals = []; const cds = []; let off = 0;
    for (const [name, data, claimed] of entries) {
      const n = Buffer.from(name); const comp = zlib.deflateRawSync(data); const size = claimed ?? data.length;
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(n.length, 26);
      const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(size, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(off, 42);
      const local = Buffer.concat([lh, n, comp]); locals.push(local); cds.push(Buffer.concat([cd, n])); off += local.length;
    }
    const central = Buffer.concat(cds); const e = Buffer.alloc(22);
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(central.length, 12); e.writeUInt32LE(off, 16);
    return Buffer.concat([...locals, central, e]);
  };
  assert.throws(() => readZip(zip([['bot/src/index.js', Buffer.alloc(5 * 1024 * 1024), 100]])), /damaged/);
  assert.equal(readZip(zip([['a.txt', Buffer.from('hello')]]))[0].data.toString(), 'hello');
  const { inspectUpdate } = require(path.join(SRC, 'big', 'ops.js'));
  const r = inspectUpdate(zip([['bot/src/index.js', Buffer.from('x')], ['bot/package.json', Buffer.from('{"version":"1"}')], ['bot/../../evil.js', Buffer.from('x')], ['bot/data/links.json', Buffer.from('{}')], ['bot/settings.txt', Buffer.from('A=1')]]));
  assert.deepEqual(r.files.map((f) => f.rel).sort(), ['package.json', 'src/index.js']);
});

test('backup names made of dots are refused', () => {
  const B = require(path.join(SRC, 'addons', 'backups.js'));
  const dir = tmpDir('bk');
  for (const name of ['..', '.', '.hidden', '../x']) {
    assert.throws(() => B.checkBackup(name, { backupDir: dir, dataDir: dir }), /Bad backup name/);
    assert.throws(() => B.restoreBackup(name, { backupDir: dir, dataDir: dir }), /Bad backup name/);
  }
});

test('Discord errors get plain words instead of "Something went wrong"', () => {
  const { DiscordAPIError } = require('discord.js');
  const { plainDiscordError } = require(path.join(SRC, 'errors.js'));
  const err = (code, status = 403) => new DiscordAPIError({ message: 'x', code }, code, status, 'POST', '/x', {});
  assert.match(plainDiscordError(err(50013)), /missing a permission/);
  assert.match(plainDiscordError(err(50007)), /direct messages/);
  assert.match(plainDiscordError(err(0, 503)), /having problems/);
  assert.equal(plainDiscordError(new Error('other')), null);
  assert.equal(plainDiscordError(null), null);
});

test('every id on the dashboard page is used once', () => {
  const html = fs.readFileSync(path.join(SRC, 'dashboard', 'index.html'), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(twice, []);
});

test('the weekly report never says "dashboard" (it is a Discord DM)', () => {
  const src = fs.readFileSync(path.join(SRC, 'more', 'reports.js'), 'utf8');
  const start = src.indexOf('async function weeklyReport');
  const body = src.slice(start, src.indexOf('\n}\n', start));
  const strings = [...body.matchAll(/(['`])((?:(?!\1).)*)\1/g)].map((m) => m[2]).filter((t) => /dashboard/i.test(t));
  assert.deepEqual(strings, []);
});
