const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { SRC, tmpDir } = require('./helpers');
const { AddonStore } = require(path.join(SRC, 'addons', 'registry.js'));
const { AddonState } = require(path.join(SRC, 'addons', 'state.js'));
const { OpenCloudError } = require(path.join(SRC, 'opencloud.js'));
const { RobloxError } = require(path.join(SRC, 'roblox.js'));

test('Game check: a Roblox outage is not a problem, and does not say old problems are fixed', async () => {
  const G = require(path.join(SRC, 'addons', 'gamewatch.js'));
  const dir = tmpDir('gw');
  const posts = [];
  let mode = 'ok';
  const down = () => { throw new RobloxError("Couldn't reach Roblox (fetch failed). Check the internet connection and try again."); };
  const ctx = {
    config: { universeId: '5', gameUniverseIds: ['5'], logChannelId: '1' },
    addons: new AddonStore(path.join(dir, 'a.json')), addonState: new AddonState(path.join(dir, 's.json')),
    roblox: { getGame: async () => (mode === 'down' ? down() : { name: 'Cafe', playing: 0 }) },
    cloud: {
      configured: true,
      listDataStoreEntryIds: async () => (mode === 'down' ? down() : []),
      request: async () => { if (mode === 'down') down(); if (mode === 'badkey') throw new OpenCloudError('not allowed', { status: 403 }); if (mode === 'busy') throw new OpenCloudError('slow down', { status: 429 }); return {}; },
    },
  };
  const client = { channels: { fetch: async () => ({ send: async (p) => { posts.push(p.embeds[0].data.title); return {}; } }) } };
  ctx.addons.update('gamewatch', { enabled: true });
  const run = async (m) => { mode = m; posts.length = 0; await G.checkGames(ctx, client); return posts.slice(); };
  assert.deepEqual(await run('ok'), []);
  assert.deepEqual(await run('down'), [], 'an outage is not "this game can\'t be found"');
  assert.deepEqual(await run('busy'), [], 'being rate limited is not a key problem');
  assert.equal((await run('badkey')).length, 1);
  assert.deepEqual(await run('down'), [], 'and it does not say the key is fixed');
  assert.deepEqual(await run('badkey'), [], 'nor alert again afterwards');
  assert.match((await run('ok'))[0], /working again/);
  mode = 'down';
  assert.match(G.summary(await G.runGameChecks(ctx)), /isn't answering/);
});

test('a temp ban that can\'t be lifted doesn\'t hold up the others; an outage waits for all of them', async () => {
  const { TempBanStore, liftExpiredTempBans } = require(path.join(SRC, 'tempbans.js'));
  const { ListStore } = require(path.join(SRC, 'listStore.js'));
  const dir = tmpDir('tb');
  const tempBans = new TempBanStore(path.join(dir, 't.json'));
  for (const id of [1, 2, 3]) tempBans.set(id, { until: 5, name: `p${id}`, moderatorTag: 'x' });
  let status = 403;
  const tried = [];
  const ctx = { config: { logChannelId: '' }, tempBans, history: new ListStore(path.join(dir, 'h.json')), roblox: { unban: async (id) => { tried.push(id); if (id === '1' || status === 0) throw new RobloxError('no', { status }); } } };
  assert.deepEqual(await liftExpiredTempBans(ctx, {}, 10), ['2', '3']);
  assert.ok(tempBans.get(1), 'the stuck one is kept and tried again');
  tempBans.set(2, { until: 5, name: 'p2' });
  status = 0; tried.length = 0;
  assert.deepEqual(await liftExpiredTempBans(ctx, {}, 10), []);
  assert.deepEqual(tried, ['1'], 'no point asking for the rest while Roblox is down');
});

test('backups include evidence, ticket chats and profile pictures, and putting one back restores them', () => {
  const B = require(path.join(SRC, 'addons', 'backups.js'));
  const root = tmpDir('bk52');
  const data = path.join(root, 'data'); const backups = path.join(root, 'backups');
  for (const d of ['evidence', 'transcripts', 'avatars', 'copies', 'damaged']) { fs.mkdirSync(path.join(data, d), { recursive: true }); fs.writeFileSync(path.join(data, d, 'a.png'), d); }
  fs.writeFileSync(path.join(data, 'links.json'), '{}'); fs.writeFileSync(path.join(data, 'bot.pid'), '123');
  const made = B.backupNow({ dataDir: data, backupDir: backups });
  assert.deepEqual(fs.readdirSync(made).sort(), ['avatars', 'bot.pid', 'evidence', 'links.json', 'transcripts']);
  // a profile picture or ticket chat that's written again must not change inside the backup
  fs.writeFileSync(path.join(data, 'avatars', 'a.png'), 'new'); fs.writeFileSync(path.join(data, 'transcripts', 'a.png'), 'new');
  assert.equal(fs.readFileSync(path.join(made, 'avatars', 'a.png'), 'utf8'), 'avatars');
  assert.equal(fs.readFileSync(path.join(made, 'transcripts', 'a.png'), 'utf8'), 'transcripts');
  const off = path.join(root, 'usb'); fs.mkdirSync(off);
  assert.equal(B.copyOffsite(made, { copyTo: off })[0].ok, true);
  assert.equal(fs.readFileSync(path.join(off, path.basename(made), 'evidence', 'a.png'), 'utf8'), 'evidence');
  assert.equal(B.checkBackup(path.basename(made), { dataDir: data, backupDir: backups }).ok, true);
  B.restoreBackup(path.basename(made), { dataDir: data, backupDir: backups }); // while the evidence file is still the same file
  assert.equal(fs.readFileSync(path.join(data, 'evidence', 'a.png'), 'utf8'), 'evidence');
  fs.rmSync(path.join(data, 'evidence'), { recursive: true }); fs.rmSync(path.join(data, 'bot.pid'));
  B.restoreBackup(path.basename(made), { dataDir: data, backupDir: backups });
  assert.equal(fs.readFileSync(path.join(data, 'evidence', 'a.png'), 'utf8'), 'evidence');
  assert.equal(fs.readFileSync(path.join(data, 'avatars', 'a.png'), 'utf8'), 'avatars');
  assert.equal(fs.existsSync(path.join(data, 'bot.pid')), false, 'an old process ID is not put back');
});

test('two copies: one that crashed is not counted, one that is running is', () => {
  const C = require(path.join(SRC, 'features', 'copies.js'));
  const data = tmpDir('cp52'); const dir = path.join(data, 'copies'); fs.mkdirSync(dir);
  const dead = spawnSync(process.execPath, ['-e', '0']).pid;
  fs.writeFileSync(path.join(dir, 'dead.json'), JSON.stringify({ id: 'dead', host: os.hostname(), pid: dead, at: Date.now() }));
  fs.writeFileSync(path.join(dir, 'live.json'), JSON.stringify({ id: 'live', host: os.hostname(), pid: process.ppid, at: Date.now() }));
  fs.writeFileSync(path.join(dir, 'nas.json'), JSON.stringify({ id: 'nas', host: 'nas', pid: dead, at: Date.now() }));
  assert.deepEqual(C.beat(data).map((o) => o.id).sort(), ['live', 'nas']);
  assert.equal(fs.existsSync(path.join(dir, 'dead.json')), false);
});

test('private saves are all or nothing, and only half-finished old ones are tidied', () => {
  const J = require(path.join(SRC, 'jsonFile.js'));
  const dir = tmpDir('pv'); const file = path.join(dir, 'x.json');
  J.writePrivate(file, '[1]');
  assert.equal(fs.readFileSync(file, 'utf8'), '[1]');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  for (const n of ['a.json.12-3.tmp', 'b.json.tmp', 'new.json.1-1.tmp', 'keep.tmp', 'c.json']) fs.writeFileSync(path.join(dir, n), 'x');
  const old = new Date(Date.now() - 7_200_000);
  for (const n of ['a.json.12-3.tmp', 'b.json.tmp', 'keep.tmp', 'c.json']) fs.utimesSync(path.join(dir, n), old, old);
  assert.equal(J.cleanTemps(dir), 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['c.json', 'keep.tmp', 'new.json.1-1.tmp', 'x.json']);
});

test('the start and stop files are kept up to date on a Mac', () => {
  const M = require(path.join(SRC, 'startup', 'macFiles.js'));
  const bot = tmpDir('mac'); const [start, stop] = M.NAMES;
  fs.writeFileSync(path.join(bot, start), 'old', { mode: 0o644 });
  assert.deepEqual(M.refresh(bot, { platform: 'linux' }), []);
  assert.deepEqual(M.refresh(bot, { platform: 'darwin' }), [start], 'a file that was taken out stays out');
  assert.match(fs.readFileSync(path.join(bot, start), 'utf8'), /launchctl enable/);
  assert.equal(fs.statSync(path.join(bot, start)).mode & 0o777, 0o755);
  assert.equal(fs.readFileSync(path.join(bot, 'backups', 'old-start-files', start), 'utf8'), 'old');
  fs.chmodSync(path.join(bot, start), 0o644);
  assert.deepEqual(M.refresh(bot, { platform: 'darwin' }), [start], 'and can always be opened');
  assert.deepEqual(M.refresh(bot, { platform: 'darwin' }), []);
  for (const n of [start, stop]) assert.equal(fs.readFileSync(path.join(SRC, '..', n), 'utf8'), fs.readFileSync(path.join(SRC, 'startup', n), 'utf8'), `${n}: both copies match`);
});

test('a log entry always fits, however long or empty', () => {
  const { buildLogEmbed } = require(path.join(SRC, 'util.js'));
  const e = buildLogEmbed({ action: 'x'.repeat(400), target: '', by: undefined, details: 'd'.repeat(5000), reason: '_'.repeat(900) }).toJSON();
  assert.ok(e.title.length <= 256);
  for (const f of e.fields) assert.ok(f.value.length >= 1 && f.value.length <= 1024, f.name);
});

test('an approval cut short by a restart goes back on the list', () => {
  const S = require(path.join(SRC, 'plus', 'safety.js')); const { PlusStore } = require(path.join(SRC, 'plus', 'store.js'));
  const plus = new PlusStore(path.join(tmpDir('ap'), 'p.json'));
  plus.approvals.push({ id: 'a', at: Date.now(), status: 'running' }, { id: 'b', at: Date.now(), status: 'approved' });
  assert.equal(S.recoverApprovals({ plus }), 1);
  assert.deepEqual(plus.approvals.map((a) => a.status), ['waiting', 'approved']);
});

test('odd names from outside never reach JavaScript\'s own things', () => {
  const a = new AddonStore(path.join(tmpDir('odd'), 'a.json'));
  for (const n of ['__proto__', 'constructor', 'toString']) { assert.equal(a.enabled(n), false); assert.deepEqual(a.settings(n), {}); assert.throws(() => a.update(n, { enabled: true }), /does not exist/); }
});

test('an outage just after an update does not put the old version back', () => {
  const root = tmpDir('rs'); const old = process.env.BOT_DATA_DIR; process.env.BOT_DATA_DIR = root;
  try {
    const R = require(path.join(SRC, 'big', 'restart.js'));
    let back = 0;
    const o = { rollback: () => { back += 1; }, exit: () => {}, log: () => {} };
    R.writeStatus({ state: 'starting', from: '51', to: '52', copy: 'c', tries: 0, at: Date.now(), error: '' });
    for (let i = 0; i < 10; i++) { R.onStart(o); R.onFail("Couldn't reach Roblox", { ...o, blame: false }); }
    assert.equal(back, 0);
    assert.equal(R.readStatus().state, 'starting');
    for (let i = 0; i < 4; i++) { R.onStart(o); if (R.readStatus().state === 'starting') { const s = R.readStatus(); R.writeStatus({ ...s, error: 'broken' }); } }
    assert.equal(back, 1, 'a version that really is broken still goes back');
  } finally { if (old === undefined) delete process.env.BOT_DATA_DIR; else process.env.BOT_DATA_DIR = old; }
});
