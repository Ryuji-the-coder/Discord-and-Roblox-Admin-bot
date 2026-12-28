const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');

const tmp = tmpDir('banmessages');
const { AddonStore, ADDONS } = require(path.join(SRC, 'addons', 'registry.js'));
const { LinkStore } = require(path.join(SRC, 'links.js'));
const { ListStore } = require(path.join(SRC, 'listStore.js'));
const { TempBanStore } = require(path.join(SRC, 'tempbans.js'));
const { RobloxError } = require(path.join(SRC, 'roblox.js'));
const { UserError } = require(path.join(SRC, 'errors.js'));
const { runAction } = require(path.join(SRC, 'dashboard.js'));
const { installBanSync } = require(path.join(SRC, 'addons', 'banSync.js'));
const N = require(path.join(SRC, 'features', 'banNotice.js'));
const B = require(path.join(SRC, 'big', 'bulkBan.js'));
const S = require(path.join(SRC, 'plus', 'safety.js'));
const { UndoStore } = require(path.join(SRC, 'features', 'undo.js'));

const JAKE = '500000000000000001'; const CLOSED = '500000000000000002';
const PEOPLE = { jake: 11, sam: 12, closed: 13, boss: 14, 11: 99 }; // someone's username can be another player's ID
const OWNER = { name: 'Admin', owner: true, perms: ['ranks', 'groupban', 'gameban', 'bulk'] };
let made = 0;

function world() {
  made += 1;
  const file = (n) => path.join(tmp, `${made}-${n}.json`);
  const calls = [];
  const dms = [];
  const links = new LinkStore(file('links'));
  links.set(JAKE, { robloxId: 11, name: 'jake' });
  links.set(CLOSED, { robloxId: 13, name: 'closed' });
  const ctx = {
    config: { serverId: '1', protectedRanks: [255], logChannelId: '', gameUniverseIds: ['5'], universeId: '5' },
    links,
    addons: new AddonStore(file('addons')),
    history: new ListStore(file('history')), strikes: new ListStore(file('strikes')), warnings: new ListStore(file('warnings')),
    tempBans: new TempBanStore(file('temp')),
    undo: new UndoStore(), // in memory: tests never touch the bot's own data folder
    roblox: {
      resolveUser: async (t) => { const id = PEOPLE[String(t).toLowerCase()]; return id ? { id, name: String(t), displayName: String(t) } : null; },
      getMembership: async (id) => (id === 14 ? { name: 'Owner', rank: 255 } : { name: 'Customer', rank: 1 }),
      getBotStanding: async () => ({ id: 1, rank: 200 }),
      ban: async (id) => { if (id === 12 && ctx.failSam) throw new RobloxError('Roblox said no', { status: 500 }); calls.push(`groupban ${id}`); },
      unban: async (id) => { calls.push(`groupunban ${id}`); },
      getBan: async () => null,
    },
    cloud: {
      configured: true,
      setRestriction: async (id, r) => { calls.push(`${r.active ? 'gameban' : 'gameunban'} ${id}${r.active ? ` ${r.durationSeconds || 'forever'} "${r.displayReason}"` : ''}`); return { permanent: !r.durationSeconds, expiresAt: r.durationSeconds ? Date.now() + r.durationSeconds * 1000 : null }; },
      getRestriction: async () => ({ banned: true }),
    },
  };
  const client = {
    users: { fetch: async (id) => ({ id, send: async (p) => { if (id === CLOSED) throw new Error('closed'); await new Promise((r) => setTimeout(r, 30)); calls.push(`dm ${id}`); dms.push(p.embeds[0].toJSON()); } }) },
    guilds: { cache: new Map() },
    channels: { fetch: async () => null },
  };
  const act = (body, account = OWNER) => runAction(ctx, client, body, account);
  const env = { ctx, client, runAction, account: OWNER };
  const one = (body, name = body.users) => B.runOne(env, B.parse(body), name);
  return { ctx, client, calls, dms, act, env, one };
}
const textOf = (dm) => JSON.stringify(dm);

test('group ban on the dashboard: they get a DM with the reason, and staff are told it went', async () => {
  const w = world();
  const msg = await w.act({ action: 'groupban', user: 'jake', reason: 'Exploiting' });
  assert.match(msg, /told by Discord DM/);
  assert.equal(w.dms.length, 1);
  assert.equal(w.dms[0].title, 'You have been banned from the Roblox group');
  assert.match(w.dms[0].description, /Your Roblox account \*\*@jake\*\* has been banned/);
  assert.match(w.dms[0].description, /permanent/);
  assert.match(textOf(w.dms[0]), /Exploiting/);
  assert.doesNotMatch(textOf(w.dms[0]), /dashboard|Admin/i, 'no mention of the dashboard or who did it');
});

test('temp ban says when it lifts; no reason typed means no empty reason', async () => {
  const w = world();
  await w.act({ action: 'grouptempban', user: 'jake', tempHours: 24 });
  assert.match(w.dms[0].title, /temporarily banned/);
  assert.match(w.dms[0].description, /The ban lifts <t:\d+:f>/);
  assert.doesNotMatch(textOf(w.dms[0]), /No reason given/);
});

test('game ban: the message is shown, the staff-only reason is not', async () => {
  const w = world();
  await w.act({ action: 'gameban', user: 'jake', hours: 168, reason: 'reported by Sam', message: 'Be nice next time' });
  assert.match(textOf(w.dms[0]), /Be nice next time/);
  assert.doesNotMatch(textOf(w.dms[0]), /reported by Sam/);
});

test('not linked or DMs closed: the ban still works and staff are told why there was no DM', async () => {
  const w = world();
  assert.match(await w.act({ action: 'groupban', user: 'sam', reason: 'x' }), /was banned.*haven't used \/verify/);
  assert.match(await w.act({ action: 'groupban', user: 'closed', reason: 'x' }), /was banned.*DMs are closed/);
  assert.equal(w.dms.length, 0);
  assert.deepEqual(w.calls, ['groupban 12', 'groupban 13']);
});

test('a ban that fails sends no message', async () => {
  const w = world();
  await assert.rejects(w.act({ action: 'groupban', user: 'boss', reason: 'x' }), /protected|below it/);
  w.ctx.links.set('500000000000000003', { robloxId: 12, name: 'sam' });
  w.ctx.failSam = true;
  await assert.rejects(w.act({ action: 'groupban', user: 'sam', reason: 'x' }), /Roblox said no/);
  assert.equal(w.dms.length, 0);
});

test('Ban messages settings: off, no reason, who did it, extra line', async () => {
  const w = world();
  assert.equal(w.ctx.addons.enabled('banmessages'), true, 'on from the start');
  w.ctx.addons.update('banmessages', { settings: { showReason: false, showWho: true, extra: 'Appeal in #appeals.' } });
  await w.act({ action: 'groupban', user: 'jake', reason: 'Secret' }, { ...OWNER, roblox: { id: 5, name: 'OwnerRbx' } });
  assert.doesNotMatch(textOf(w.dms[0]), /Secret/);
  assert.match(w.dms[0].description, /\*\*OwnerRbx\*\* banned your Roblox account[\s\S]*Appeal in #appeals\./);
  w.ctx.addons.update('banmessages', { enabled: false });
  assert.doesNotMatch(await w.act({ action: 'groupban', user: 'jake', reason: 'x' }), /Discord/);
  assert.equal(w.dms.length, 1);
});

test('Ban sync bans them from Discord only after their message has gone', async () => {
  const w = world();
  w.ctx.addons.update('bansync', { enabled: true });
  w.client.guilds.cache.set('1', { id: '1', name: 'Main', bans: { create: async (id) => { w.calls.push(`discordban ${id}`); }, remove: async () => {} } });
  installBanSync(w.ctx, w.client);
  await w.act({ action: 'groupban', user: 'jake', reason: 'x' });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(w.calls, ['groupban 11', `dm ${JAKE}`, `discordban ${JAKE}`]);
  w.calls.length = 0;
  await w.one({ what: 'bothban', users: 'jake', hours: 0, reason: 'x' });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(w.calls.map((c) => c.split(' ')[0]), ['groupban', 'gameban', 'dm', 'discordban'], 'also when banned from both');
});

test('ban sync never waits for ever', async () => {
  N.hold(777);
  const waiting = N.wait(777).then(() => 'went');
  N.release(777);
  assert.equal(await waiting, 'went');
  assert.equal(await Promise.race([N.wait(12345).then(() => 'free'), new Promise((r) => setTimeout(() => r('stuck'), 200))]), 'free');
});

test('Bulk bans: group and game gives one message, with everything in it', async () => {
  const w = world();
  const r = await w.one({ what: 'bothban', users: 'jake', hours: 168, reason: 'Raiding', message: 'See you in a week' });
  assert.equal(r.ok, true);
  assert.deepEqual(w.calls.map((c) => c.split(' ')[0]), ['groupban', 'gameban', 'dm']);
  assert.match(w.calls[1], /604800 "See you in a week"/);
  assert.equal(w.dms.length, 1);
  assert.equal(w.dms[0].title, 'You have been temporarily banned from the Roblox group and the game');
  assert.match(textOf(w.dms[0]), /Raiding[\s\S]*See you in a week/);
  assert.equal(w.ctx.history.list(11).length, 2, 'both are in /history');
  assert.match(r.text, /told by Discord DM/);
});

test('Bulk bans: permanent, unban, not telling them, and problems', async () => {
  const w = world();
  assert.equal((await w.one({ what: 'groupban', users: 'jake', hours: 0, reason: 'x', tell: false })).ok, true);
  assert.equal(w.dms.length, 0, 'unticked: no message');
  assert.equal(w.ctx.tempBans.get(11), null);
  assert.equal((await w.one({ what: 'bothunban', users: 'jake' })).ok, true);
  assert.equal(w.dms.length, 0, 'no message for unbans');
  assert.deepEqual(w.calls.slice(1), ['groupunban 11', 'gameunban 11']);
  const gone = await w.one({ what: 'groupban', users: 'nobody_here', hours: 0, reason: 'x' });
  assert.equal(gone.ok, false);
  assert.match(gone.text, /couldn't find a Roblox user called "nobody_here"/);
  const boss = await w.one({ what: 'bothban', users: 'boss', hours: 0, reason: 'x' });
  assert.equal(boss.ok, false);
  assert.equal(boss.text.match(/protected|below it/g).length, 1, 'the same problem is said once');
  assert.doesNotMatch(boss.text, /\*\*|\]\(http/, 'plain text');
  w.ctx.failSam = true;
  const half = await w.one({ what: 'bothban', users: 'sam', hours: 0, reason: 'x' });
  assert.equal(half.ok, false);
  assert.match(half.text, /Group: Roblox said no @sam is banned from the game/);
});

test('Bulk bans: checks what is sent', () => {
  const ok = { what: 'groupban', users: 'a1, @a1\nb2', hours: 0, reason: 'x' };
  assert.deepEqual(B.parse(ok).names, ['a1', 'b2']);
  assert.throws(() => B.parse({ ...ok, what: 'constructor' }), UserError);
  assert.throws(() => B.parse({ ...ok, hours: undefined }), /length/, 'a missing length is never read as permanent');
  assert.throws(() => B.parse({ ...ok, hours: null }), /length/);
  assert.throws(() => B.parse({ ...ok, hours: '' }), /length/);
  assert.throws(() => B.parse({ ...ok, hours: 5 }), /length/);
  assert.throws(() => B.parse({ ...ok, reason: ' ' }), /reason/);
  assert.throws(() => B.parse({ ...ok, users: Array.from({ length: 51 }, (_, i) => `p${i}`).join(' ') }), /50/);
});

test('Bulk bans: owner only until the add-on is on, then the tick-boxes decide', () => {
  const w = world();
  const staff = (...perms) => ({ name: 'jo', perms });
  const may = (account, what, opts) => { try { B.assertAllowed(w.ctx, account, B.WHAT[what], opts); return true; } catch { return false; } };
  assert.equal(ADDONS.bulkbans.builtIn, undefined, 'starts off');
  assert.equal(may(OWNER, 'bothban'), true);
  assert.equal(may(staff('bulk', 'groupban', 'gameban'), 'groupban'), false);
  w.ctx.addons.update('bulkbans', { enabled: true });
  assert.equal(may(staff('bulk', 'groupban', 'gameban'), 'bothban'), true);
  assert.equal(may(staff('bulk', 'groupban'), 'groupban'), true);
  assert.equal(may(staff('bulk', 'groupban'), 'bothban'), false);
  assert.equal(may(staff('groupban', 'gameban'), 'groupban'), false);
});

test('Two-person approval: the whole list is one request, and approving it runs it', async () => {
  const w = world();
  w.ctx.addons.update('twoperson', { enabled: true });
  const staff = { name: 'jo', perms: ['bulk', 'groupban', 'gameban'] };
  assert.equal(S.needsSecond(w.ctx, staff, { action: 'bulkban' }), true);
  w.ctx.addons.update('twoperson', { settings: { bulk: false } });
  assert.equal(S.needsSecond(w.ctx, staff, { action: 'bulkban' }), true, 'bans need it');
  assert.equal(S.needsSecond(w.ctx, staff, { action: 'bulkunban' }), false);
  const msg = await w.act({ action: 'bulkban', what: 'groupban', users: 'jake\nnobody_here', hours: 24, reason: 'x', approvedBy: 'amy' }, staff);
  assert.match(msg, /1 of 2 done\. Problems: nobody_here/);
  await assert.rejects(w.act({ action: 'bulkban', what: 'groupban', users: 'jake', hours: 24, reason: 'x' }, staff), /Only the owner/);
});
