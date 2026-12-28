// v52.1: "Roblox or Discord isn't answering" must never be taken for "gone", "refused" or "nobody".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const R = (n) => require(path.join(SRC, n));
const { RobloxError } = R('roblox.js');
const { AddonStore } = R('addons/registry.js');
const { AddonState } = R('addons/state.js');
const down = async () => { throw new RobloxError("Couldn't reach Roblox"); };
const quiet = async (f) => { const w = console.warn; console.warn = () => {}; try { return await f(); } finally { console.warn = w; } };
const gone = () => Object.assign(new Error('Unknown Member'), { code: 10007 });

function claimWorld({ addonState = null } = {}) {
  const w = { rank: 1, sets: 0, failSave: false, setRole: null, claim: { userId: 11, name: 'jake', rank: 10, cost: 500, status: 'pending', at: Math.random() } };
  w.ctx = {
    config: { gameUniverseIds: ['5'], protectedRanks: [], logChannelId: '' }, history: { add() {} }, links: null, addonState,
    cloud: { configured: true, listDataStoreEntryIds: async () => ['11'], getDataStoreText: async () => JSON.stringify(w.claim), setDataStoreText: async (u, d, i, t) => { if (w.failSave) { w.failSave = false; throw new Error('down'); } w.claim = JSON.parse(t); }, publish: async () => {} },
    roblox: { getRoles: async () => [{ id: 1, name: 'Customer', rank: 1 }, { id: 3, name: 'Barista', rank: 10 }], getMembership: async () => ({ id: w.rank === 1 ? 1 : 3, name: 'x', rank: w.rank }), getBotStanding: async () => ({ id: 1, rank: 200 }), setRole: async () => { w.sets += 1; if (w.setRole) return w.setRole(); w.rank = 10; return {}; } },
  };
  w.run = () => quiet(() => R('rankclaims.js').processRankClaims(w.ctx, {}));
  return w;
}
test('Rank Shop: a promotion that went through is never refunded', async () => {
  const w = claimWorld(); w.failSave = true;
  await w.run(); assert.equal(w.claim.status, 'pending');
  await w.run(); assert.equal(w.claim.status, 'done'); assert.equal(w.sets, 1);
  const t = claimWorld(); t.setRole = () => { t.rank = 10; return down(); }; // it worked, but the answer got lost
  await t.run(); await t.run(); assert.equal(t.claim.status, 'done'); assert.equal(t.sets, 1);
});
test('Rank Shop: remembered over a restart, and real refusals still refund', async () => {
  const file = path.join(tmpDir('rc'), 's.json');
  const w = claimWorld({ addonState: new AddonState(file) }); w.failSave = true;
  await w.run();
  delete require.cache[path.join(SRC, 'rankclaims.js')];
  w.ctx.addonState = new AddonState(file);
  await w.run(); assert.equal(w.claim.status, 'done');
  const r = claimWorld(); r.setRole = async () => { throw new RobloxError('no', { status: 403 }); };
  await r.run(); assert.equal(r.claim.status, 'failed');
  const had = claimWorld(); had.rank = 10; // already that rank before claiming
  await had.run(); assert.equal(had.claim.status, 'failed'); assert.match(had.claim.reason, /already have/);
});

function moreCtx(name, extra = {}) {
  const dir = tmpDir(name);
  const { MoreStore } = R('more/store.js');
  return { config: { logChannelId: '', serverId: '1' }, addons: new AddonStore(path.join(dir, 'a.json')), more: MoreStore ? new MoreStore(path.join(dir, 'm.json')) : undefined, ...extra };
}
test('temporary ranks: an outage waits, a refusal is reported, a manual end says why', async () => {
  const G = R('more/guard.js'); const { ms } = R('more/store.js');
  let mode = 'down'; let set = 0;
  const ctx = moreCtx('tr', { roblox: { getMembership: async () => (mode === 'down' ? down() : { rank: 100 }), setRole: async () => { if (mode === 'busy') throw new RobloxError('x', { status: 503 }); if (mode === 'no') throw new RobloxError('not allowed', { status: 403 }); set += 1; } } });
  const add = (id) => ms(ctx).tempRanks.push({ id, robloxId: 11, name: 'jake', rank: 100, rankName: 'Manager', prevRoleId: 1, prevName: 'Customer', until: Date.now() - 1, done: false });
  add('a');
  await quiet(async () => {
    for (mode of ['down', 'busy']) assert.deepEqual(await G.endTempRanks(ctx, null), []);
    mode = 'down'; await assert.rejects(G.endTempRanks(ctx, null, Date.now(), 'a'), /couldn't be put back yet/);
    mode = 'ok'; assert.equal((await G.endTempRanks(ctx, null))[0].result, 'back to Customer'); assert.equal(set, 1);
    add('b'); mode = 'no'; assert.match((await G.endTempRanks(ctx, null))[0].result, /couldn't put back/);
    assert.deepEqual(await G.endTempRanks(ctx, null), [], 'only reported once');
  });
});
test('temporary roles: tried again when Discord is down, finished when they left', async () => {
  const G = R('more/guard.js'); const { ms } = R('more/store.js');
  const ctx = moreCtx('to'); let mode = 'down'; let removed = 0;
  const guild = { members: { fetch: async () => { if (mode === 'down') throw new Error('503'); if (mode === 'left') throw gone(); return { roles: { remove: async () => { removed += 1; } } }; } } };
  const client = { guilds: { cache: new Map([['1', guild]]) } };
  const add = () => ms(ctx).tempRoles.push({ id: 'x', guildId: '1', userId: '5', roleId: '9', until: 1, done: false }); // long overdue (the bot was off)
  await quiet(async () => {
    add(); assert.equal(await G.endTempRoles(ctx, client), 0); mode = 'ok'; assert.equal(await G.endTempRoles(ctx, client), 1); assert.equal(removed, 1);
    add(); mode = 'left'; assert.equal(await G.endTempRoles(ctx, client), 1);
    add(); mode = 'down'; const now = Date.now(); await G.endTempRoles(ctx, client, now); assert.equal(await G.endTempRoles(ctx, client, now + 2 * 86_400_000), 1, 'gives up after a day of trying');
  });
});
test('findMember: null only when Discord says they are not there', async () => {
  const { findMember } = R('errors.js');
  assert.equal(await findMember({ members: { fetch: async () => { throw gone(); } } }, 1), null);
  await assert.rejects(findMember({ members: { fetch: async () => { throw new Error('503'); } } }, 1), /503/);
});
test('the API key is only given up on when Roblox says it is not allowed', async () => {
  const { RobloxClient } = R('roblox.js');
  const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  const make = (key) => new RobloxClient({ cookie: 'c', groupId: '1', apiKey: 'k', fetchImpl: async (u) => (/apis/.test(u) ? key() : J({})) });
  let r = make(() => J({ groupJoinRequests: [] })); await r.acceptJoinRequest(5); assert.equal(r.useGroupKey(), true);
  for (const s of [429, 500]) { r = make(() => J({}, s)); await r.setRole(5, 1); assert.equal(r.useGroupKey(), true, String(s)); }
  r = make(() => { throw new TypeError('fetch failed'); }); await r.setRole(5, 1); assert.equal(r.useGroupKey(), true);
  r = make(() => J({}, 403)); await r.setRole(5, 1); assert.equal(r.useGroupKey(), false);
});
test('a connection that drops halfway is "couldn\'t reach Roblox"', async () => {
  const half = async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => { throw new TypeError('terminated'); } });
  const { RobloxClient } = R('roblox.js'); const { OpenCloudClient, OpenCloudError } = R('opencloud.js');
  await assert.rejects(new RobloxClient({ cookie: 'c', groupId: '1', fetchImpl: half }).getMembership(1), (e) => e instanceof RobloxError && !e.status);
  await assert.rejects(new OpenCloudClient({ apiKey: 'k', universeId: '5', fetchImpl: half }).getRestriction(1), (e) => e instanceof OpenCloudError && /Couldn't reach/.test(e.message));
});
test('an older version is spotted before it is installed', () => {
  const ops = R('big/ops.js'); const { makeZip } = R('dash/zip.js');
  if (typeof makeZip !== 'function') return; // no zip writer to test with
  const zip = (v) => makeZip([{ name: 'bot/package.json', data: Buffer.from(JSON.stringify({ version: v })) }, { name: 'bot/src/index.js', data: Buffer.from('1') }]);
  const mine = JSON.parse(fs.readFileSync(path.join(SRC, '..', 'package.json'), 'utf8')).version;
  assert.equal(ops.inspectUpdate(zip('50.1.1')).older, true);
  assert.equal(ops.inspectUpdate(zip(mine)).older, false);
  assert.equal(ops.inspectUpdate(zip('999.0.0')).older, false);
});
test('odd names at sign-in are just wrong names', () => {
  const { DashboardUsers } = R('dashboardUsers.js');
  const u = new DashboardUsers(path.join(tmpDir('un'), 'u.json'), { ownerName: 'Admin', ownerPassword: 'x'.repeat(12) });
  for (const n of ['__proto__', 'constructor', 'toString']) { assert.equal(u.check(n, 'x'), null); assert.equal(u.get(n), null); assert.equal(u.wrongPassword(n), null); }
  u.add('sam', 'sam-password-1', ['ranks'], 'Admin');
  assert.equal(new DashboardUsers(u.file, { ownerName: 'Admin', ownerPassword: 'x'.repeat(12) }).check('Sam', 'sam-password-1').name, 'sam');
});
