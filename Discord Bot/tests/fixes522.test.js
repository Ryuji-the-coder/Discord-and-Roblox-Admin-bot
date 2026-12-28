// v52.2: every Roblox and Discord call broken on purpose. Nothing may be lost, posted twice, or left half done.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const R = (n) => require(path.join(SRC, n));
const outbox = R('outbox.js');
outbox.useFile(path.join(tmpDir('outbox'), 'outbox.json')); // never the real one
const { RobloxError } = R('roblox.js');
const { AddonStore } = R('addons/registry.js');
const { ListStore } = R('listStore.js');
const C = R('staffplus/common.js');
const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2027, 0, 1, 12, 30); // a Friday
const down = async () => { throw new RobloxError("Couldn't reach Roblox (fetch failed). Check the internet connection and try again."); };
const busy = () => Object.assign(new Error('Service Unavailable'), { status: 503, name: 'HTTPError' });
const refused = () => Object.assign(new Error('Missing Permissions'), { status: 403, code: 50013, name: 'DiscordAPIError[50013]' });
const quiet = async (f) => { const { warn, log } = console; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { Object.assign(console, { warn, log }); } };

/** A pretend Discord. w.mode: 'ok' | 'down' | 'no' */
function world(name) {
  const dir = tmpDir(name);
  const w = { mode: 'ok', sent: [], edits: 0, dir };
  const gate = () => { if (w.mode === 'down') throw busy(); if (w.mode === 'no') throw refused(); };
  const channel = { id: '20', name: 'c', send: async (p) => { gate(); w.sent.push(JSON.stringify(p)); return { id: String(900 + w.sent.length), channelId: '20' }; }, messages: { fetch: async () => { gate(); return { edit: async () => { gate(); w.edits += 1; } }; } }, delete: async () => { gate(); w.deleted = true; } };
  w.client = { channels: { fetch: async () => { gate(); return channel; } }, users: { fetch: async (id) => ({ id, send: async (p) => { gate(); w.sent.push(`DM ${id} ${JSON.stringify(p)}`); return { id: '1' }; } }) }, guilds: { cache: new Map() } };
  w.saved = {};
  w.cloudDown = false;
  const g = async (f) => { if (w.cloudDown) return down(); return f(); };
  w.ctx = {
    config: { serverId: '1', logChannelId: '20', gameUniverseIds: ['5', '6'], universeId: '5', groupId: '1' },
    addons: new AddonStore(path.join(dir, 'a.json')), links: null, history: new ListStore(path.join(dir, 'h.json')),
    more: new (R('more/store.js').MoreStore)(path.join(dir, 'm.json')), staffplus: new (R('staffplus/store.js').StaffPlusStore)(path.join(dir, 's.json')),
    bigStorePath: path.join(dir, 'b.json'),
    cloud: { configured: true, publish: async () => g(async () => {}), getDataStoreText: async (u, s, k) => g(async () => w.saved[`${u}/${s}/${k}`] ?? null), setDataStoreText: async (u, s, k, v) => g(async () => { w.saved[`${u}/${s}/${k}`] = v; }), setDataStoreValue: async (u, s, k, v) => g(async () => { w.saved[`${u}/${s}/${k}`] = v; }) },
    roblox: { getMembership: async () => ({ id: 3, name: 'Barista', rank: 10 }) },
  };
  w.on = (n, settings) => { if (settings) w.ctx.addons.update(n, { settings }); w.ctx.addons.update(n, { enabled: true }); };
  return w;
}

test('waiting messages: kept in an outage, sent once, never kept after a real "no"', async () => {
  const w = world('ob');
  await quiet(async () => {
    w.mode = 'no';
    assert.equal(await C.post(w.client, '20', { content: 'a' }, { keep: 60 }), null);
    assert.equal(outbox.waiting(), 0);
    w.mode = 'down';
    assert.equal(await C.post(w.client, '20', { content: 'not kept' }), null);
    assert.equal(outbox.waiting(), 0);
    await C.post(w.client, '20', { embeds: [new C.EmbedBuilder().setTitle('kept')], files: [Buffer.from('x')] }, { keep: 60 });
    assert.equal(await C.dm(w.client, '7', 'hello', { keep: 60 }), false);
    assert.equal(await outbox.flush(w.client), 0);
    assert.equal(outbox.waiting(), 2);
    w.mode = 'ok';
    assert.equal(await outbox.flush(w.client), 2);
    assert.equal(await outbox.flush(w.client), 0);
    assert.equal(w.sent.length, 2);
    assert.match(w.sent[0], /"title":"kept"/);
    assert.doesNotMatch(w.sent[0], /files/);
    w.mode = 'down';
    await C.post(w.client, '20', { content: 'too old' }, { keep: 5 });
    w.mode = 'ok';
    assert.equal(await outbox.flush(w.client, null, Date.now() + 6 * MIN), 0);
    assert.equal(outbox.waiting(), 0);
  });
});

test('log entries and cafe points arrive after an outage', async () => {
  const w = world('lg');
  await quiet(async () => {
    const { postLog, buildLogEmbed } = R('util.js');
    w.mode = 'down';
    await postLog(w.client, w.ctx.config, buildLogEmbed({ action: 'Banned', target: 'jake', by: 'sam' }));
    const A = R('addons/attendance.js');
    w.cloudDown = true;
    await assert.rejects(A.giftPoints(w.ctx, 11, 5, 'by hand')); // someone is waiting for the answer: say it failed
    await A.giftPoints(w.ctx, 11, 100, 'Staff of the month', { later: true });
    await outbox.flush(w.client, w.ctx);
    assert.equal(outbox.waiting(), 2);
    w.mode = 'ok'; w.cloudDown = false;
    await outbox.flush(w.client, w.ctx);
    assert.equal(outbox.waiting(), 0);
    assert.match(w.sent[0], /Banned/);
    assert.equal(Object.keys(w.saved).filter((k) => k.includes('/11_')).length, 1);
  });
});

test('booked staff-only mode: tries again, only for the games that missed it, and never over a newer change', async () => {
  const w = world('lk');
  const G = R('plus/game.js');
  const store = (w.ctx.plus = new (R('plus/store.js').PlusStore)(path.join(w.dir, 'p.json')));
  w.on('stafflock', { minRank: 5 });
  const book = (o) => { store.locks = [{ id: 'l', at: T0 - 1000, by: 'a', message: '', repeat: 'none', done: false, on: false, ...o }]; };
  await quiet(async () => {
    book();
    w.cloudDown = true;
    await G.runLocks(w.ctx, w.client, T0);
    assert.equal(store.locks[0].done, false);
    w.cloudDown = false;
    await G.runLocks(w.ctx, w.client, T0 + MIN);
    assert.equal(store.locks[0].done, true);
    assert.equal(w.saved['6/AdminBot_Events/lock'].on, false);
    // one game out of two
    const set = w.ctx.cloud.setDataStoreValue;
    const tries = [];
    let sixDown = true;
    w.ctx.cloud.setDataStoreValue = async (u, ...a) => { tries.push(u); return u === '6' && sixDown ? down() : set(u, ...a); };
    book({ on: true });
    await G.runLocks(w.ctx, w.client, T0);
    assert.deepEqual(store.locks[0].missing, ['6']);
    sixDown = false;
    await G.runLocks(w.ctx, w.client, T0 + MIN);
    assert.deepEqual(tries, ['5', '6', '6']);
    assert.equal(store.locks[0].done, true);
    // someone opened it by hand while a booked lock was still trying
    sixDown = true;
    book({ on: true });
    await G.runLocks(w.ctx, w.client, T0);
    sixDown = false;
    await new Promise((r) => { setTimeout(r, 5); });
    await G.setLock(w.ctx, w.client, { on: false, by: 'boss' });
    await G.runLocks(w.ctx, w.client, T0 + MIN);
    assert.equal(w.saved['6/AdminBot_Events/lock'].on, false);
    assert.equal(store.locks[0].done, true);
    // still down after 15 minutes: said in the log
    w.sent.length = 0;
    w.cloudDown = true;
    book();
    store.lock = null;
    await G.runLocks(w.ctx, w.client, T0);
    await G.runLocks(w.ctx, w.client, T0 + 16 * MIN);
    assert.equal(store.locks[0].done, true);
    assert.match(w.sent.join(), /Booked change didn't work/);
  });
});

test('double points: past midnight, and games that missed it are told again', async () => {
  const w = world('dp');
  const P = R('more/reports.js');
  w.on('doublepoints', { schedule: 'fri 22:00-02:00 x2', channelId: '200000000000000020' });
  const at = (d, h, m = 0) => P.currentBoost(w.ctx, Date.UTC(2027, 0, d, h, m));
  assert.equal(at(1, 21, 59), null);
  assert.equal(at(1, 22).until, Date.UTC(2027, 0, 2, 2));
  assert.equal(at(2, 1, 59).until, Date.UTC(2027, 0, 2, 2));
  assert.equal(at(2, 2), null);
  assert.equal(at(1, 1), null); // Thursday night isn't Friday
  assert.equal(P.parseEvents('fri 22:00-22:00 x2').problems.length, 1);
  await quiet(async () => {
    w.cloudDown = true;
    await P.syncBoost(w.ctx, w.client, Date.UTC(2027, 0, 1, 22, 5));
    w.cloudDown = false;
    await P.syncBoost(w.ctx, w.client, Date.UTC(2027, 0, 1, 22, 6));
    assert.equal(w.saved['5/AdminBot_Events/boost'].x, 2);
    assert.equal(w.saved['6/AdminBot_Events/boost'].x, 2);
    await P.syncBoost(w.ctx, w.client, Date.UTC(2027, 0, 1, 22, 7));
    assert.equal(w.sent.length, 1); // announced once
  });
});

test('seasons, quiz list, repeat offenders and word filter', async () => {
  const w = world('bg');
  const F = R('big/features.js');
  const B = R('big/store.js').bs(w.ctx);
  const key = `5/${F.LEADERBOARD}/top`;
  await quiet(async () => {
    B.d.season = { id: 'old', name: 'Old', started: 1 };
    w.saved[key] = JSON.stringify({ seasonId: 'old', top: [{ id: 11, name: 'jake', points: 9 }] });
    w.cloudDown = true;
    await assert.rejects(F.newSeason(w.ctx, 'New', 'a'));
    w.cloudDown = false;
    const set = w.ctx.cloud.setDataStoreText;
    w.ctx.cloud.setDataStoreText = async (u, s, k, v) => (k === 'season' ? down() : set(u, s, k, v)); // the second step fails
    await assert.rejects(F.newSeason(w.ctx, 'New', 'a'), /old one carries on/);
    assert.equal(B.d.season.id, 'old');
    assert.match(w.saved[key], /jake/);
    w.ctx.cloud.setDataStoreText = set;
    await F.newSeason(w.ctx, 'New', 'a');
    assert.equal(B.d.pastSeasons.length, 1);
    assert.equal(B.d.pastSeasons[0].top[0].name, 'jake');
    // quiz list
    const Q = R('quizcentre.js');
    let wrote = 0;
    const list = { config: {}, cloud: { getDataStoreText: down, setDataStoreText: async () => { wrote += 1; } } };
    await assert.rejects(Q.removePending(list, '5', [1]));
    assert.equal(wrote, 0);
    list.cloud.getDataStoreText = async () => { throw new RobloxError('Entry not found', { status: 404 }); };
    await Q.removePending(list, '5', [1]);
    assert.equal(wrote, 1);
    // offences
    for (const a of ['Kicked', 'Strike undone', 'Strikes expired', 'Temporary group ban ended', 'Unbanned from the game', 'Game ban undone']) w.ctx.history.add(11, { action: a, name: 'jake' });
    assert.equal(F.repeatOffenders(w.ctx, { min: 2 }).length, 0);
    w.ctx.history.add(11, { action: 'Banned from the game', name: 'jake' });
    assert.equal(F.repeatOffenders(w.ctx, { min: 2 })[0].count, 2);
    // word filter
    let made = 0;
    let look = 'ok';
    const rule = { id: '1', edit: async () => rule, delete: async () => { throw busy(); } };
    w.client.guilds.cache.set('1', { autoModerationRules: { fetch: async () => { if (look === 'down') throw busy(); if (look === 'gone') throw Object.assign(new Error('Unknown'), { code: 10066, status: 404 }); return rule; }, create: async () => { made += 1; return rule; } } });
    await F.syncWordFilter(w.ctx, w.client, { words: 'bad' });
    look = 'down';
    await assert.rejects(F.syncWordFilter(w.ctx, w.client, { words: 'bad,worse' }), /wasn't changed/);
    look = 'ok';
    await assert.rejects(F.syncWordFilter(w.ctx, w.client, { words: '' }), /still on/);
    assert.equal(made, 1);
    look = 'gone';
    await F.syncWordFilter(w.ctx, w.client, { words: 'bad' });
    assert.equal(made, 2);
  });
});

test('raid lockdown: the old level always comes back, even if another raid starts first', async () => {
  const w = world('rd');
  const S = R('extras/safety.js');
  w.ctx.extrasStore = undefined;
  const { xs, ExtrasStore } = R('extras/store.js');
  if (ExtrasStore) w.ctx.extras = new ExtrasStore(path.join(w.dir, 'x.json'));
  let level = 1;
  let ok = true;
  const guild = { id: '1', name: 'G', get verificationLevel() { return level; }, setVerificationLevel: async (l) => { if (!ok) throw busy(); level = l; } };
  w.client.guilds.cache.set('1', guild);
  await quiet(async () => {
    await S.lockdown(w.ctx, w.client, guild, { minutes: 5 });
    assert.equal(level, 3);
    ok = false;
    await S.endDueLockdowns(w.ctx, w.client, Date.now() + 6 * MIN);
    assert.equal(level, 3);
    ok = true;
    await new Promise((r) => { setTimeout(r, 5); });
    await S.lockdown(w.ctx, w.client, guild, { minutes: 5 }); // a second raid before it could be lifted
    await S.endDueLockdowns(w.ctx, w.client, Date.now() + 6 * MIN);
    assert.equal(level, 1);
    assert.equal(xs(w.ctx).raid['1'], undefined);
  });
});

test('boards are never posted twice, and reports wait instead of saying 0', async () => {
  const w = world('bd');
  const P = R('more/reports.js');
  const F = R('big/features.js');
  F.resetStatsCache();
  await quiet(async () => {
    w.on('shiftboard', { channelId: '200000000000000020' });
    await P.updateBoard(w.ctx, w.client, T0);
    w.mode = 'down';
    await P.updateBoard(w.ctx, w.client, T0 + MIN);
    w.mode = 'ok';
    await P.updateBoard(w.ctx, w.client, T0 + 2 * MIN);
    assert.equal(w.sent.length, 1);
    w.sent.length = 0;
    w.on('dailyreport', { channelId: '200000000000000020', time: '12:00' });
    w.saved[`5/${F.CAFE_STATS}/2026-12-31`] = JSON.stringify({ orders: 42 });
    w.cloudDown = true;
    assert.equal(await F.dailyReport(w.ctx, w.client, T0), null);
    w.cloudDown = false;
    await F.dailyReport(w.ctx, w.client, T0 + MIN);
    await F.dailyReport(w.ctx, w.client, T0 + 2 * MIN);
    assert.equal(w.sent.length, 1);
    assert.match(w.sent[0], /Orders:\*\* 42/);
  });
});

test('booked announcements: try again, and never send the part that worked twice', async () => {
  const { ScheduledStore } = R('features/scheduled.js');
  const st = new ScheduledStore(path.join(tmpDir('sc'), 's.json'));
  const item = st.add({ at: T0, message: 'Hello', discord: true, game: true, by: 'a' }, T0 - 10 * MIN);
  const got = [];
  let bad = 'game';
  const post = async (x, part) => { if (part === bad) await down(); got.push(part); return part; };
  await st.runDue(post, T0);
  assert.equal(item.status, 'waiting');
  bad = '';
  await st.runDue(post, T0 + MIN);
  assert.equal(item.status, 'posted');
  assert.deepEqual(got, ['discord', 'game']);
  const no = st.add({ at: T0, message: 'Hello', discord: true, by: 'a' }, T0 - 10 * MIN);
  await st.runDue(async () => { throw refused(); }, T0);
  assert.equal(no.status, 'failed'); // a real "no" isn't repeated
  const late = st.add({ at: T0, message: 'Hello', game: true, by: 'a' }, T0 - 10 * MIN);
  await st.runDue(down, T0 + 61 * MIN);
  assert.equal(late.status, 'failed');
});

test('dates, anniversaries, orders and the invite DM', async () => {
  const w = world('dt');
  const S = R('staffplus/community.js');
  assert.throws(() => S.parseWhen('31/02 18:00', T0), /doesn't look right/);
  assert.ok(S.parseWhen('28/02 18:00', T0));
  assert.ok(S.parseWhen('28/03/27 18:00', T0)); // the day the clocks change
  await quiet(async () => {
    w.on('staffcare', { celebrateChannelId: '200000000000000020' });
    w.ctx.staffplus.roster['11'] = { name: 'jake', rank: 10 };
    w.ctx.staffplus.people['11'] = { staffSince: Date.UTC(2027, 0, 31, 12) };
    for (let d = 0; d < 40; d += 1) await R('staffplus/people.js').checkAnniversaries(w.ctx, w.client, Date.UTC(2027, 1, 1, 12) + d * DAY);
    assert.equal(w.sent.filter((x) => /1 month/.test(x)).length, 1);
    const L = R('more/live.js');
    for (const d of ['2026-12-31', '2026-12-10']) w.saved[`5/${L.ORDERS_STORE}/${d}`] = JSON.stringify({ paid: 20, done: 20, staff: { 11: { n: 'jake', p: 20, c: 0 } } });
    const o = await L.ordersByDay(w.ctx, 31, T0);
    assert.equal(o.everyone[0].orders, 40);
    assert.equal(o.staff[0].orders, 20); // "this week" is still a week
    w.on('livecafe', { channelId: '200000000000000020' });
    w.sent.length = 0;
    w.ctx.cloud.listDataStoreEntryIds = down;
    await L.updateLive(w.ctx, w.client, T0);
    assert.equal(w.sent.length, 0);
    let p;
    await R('dashboardInvites.js').sendInviteDm({ send: async (x) => { p = x; } }, { link: 'https://a.ts.net/#setup=x', groupName: 'Cafe', invitedBy: 'Sam', expires: T0, verifiedAs: null, serverName: 'Main' });
    assert.doesNotMatch(JSON.stringify(p.embeds[0].toJSON()), /dashboard/i);
  });
});

test('nothing the bot builds for Discord says "dashboard"', () => {
  // Looks through the code for the word inside an embed, log entry, post or DM (not the web pages themselves).
  const fs = require('node:fs');
  const bad = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'dashboard') walk(f); } else if (f.endsWith('.js')) {
        fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
          const code = line.replace(/^\s*(\/\/|\*).*/, '').replace(/\s\/\/ .*$/, '').replace(/require\([^)]*\)/g, '').replace(/record\(.*/, '');
          if (/\.(setTitle|setDescription|setFooter|setAuthor|addFields|setLabel|setPlaceholder)\(|buildLogEmbed\(|C\.(post|dm|tellManagers)\(|\b(send|reply|editReply)\(\{/.test(code) && /['"`][^'"`]*\bdashboard\b[^'"`]*['"`]/i.test(code) && /[ (]dashboard|dashboard[ )]/i.test(code)) bad.push(`${path.relative(SRC, f)}:${i + 1}`);
        });
      }
    }
  };
  walk(SRC);
  assert.deepEqual(bad.filter((x) => !/^dashboard\.js|^dash\//.test(x) || /postLog/.test(x)), []);
  assert.doesNotMatch(fs.readFileSync(path.join(SRC, 'dashboard.js'), 'utf8'), /buildLogEmbed\([^\n]*\(dashboard\)/);
});

test('applications and leave: the role arrives after an outage, and staff are told the truth about the DM', async () => {
  const w = world('ap');
  const A = R('addons/applications.js');
  w.ctx.applications = new A.ApplicationStore(path.join(w.dir, 'ap.json'));
  w.on('applications', { acceptRoleId: '300000000000000001', channelId: '200000000000000020' });
  let roles = 0;
  w.client.guilds.cache.set('1', { id: '1', members: { fetch: async () => { if (w.mode === 'down') throw busy(); return { roles: { add: async () => { roles += 1; } } }; } } });
  const add = (id) => { const x = { id, discordId: '7', discordTag: 'jake', title: 'Staff application', answers: [], status: 'pending', guildId: null }; w.ctx.applications.items.push(x); };
  await quiet(async () => {
    add('a'); add('b'); add('c');
    w.mode = 'down';
    assert.match((await A.decide(w.ctx, w.client, 'a', true, 'boss')).dmNote, /as soon as it is/);
    assert.equal(roles, 0);
    w.mode = 'ok';
    await outbox.flush(w.client, w.ctx);
    assert.equal(roles, 1);
    assert.match(w.sent[0], /accepted/);
    assert.match((await A.decide(w.ctx, w.client, 'b', true, 'boss')).dmNote, /been sent a DM/);
    w.mode = 'no';
    assert.match((await A.decide(w.ctx, w.client, 'c', false, 'boss')).dmNote, /DMs are off/);
    assert.doesNotMatch(require('node:fs').readFileSync(path.join(w.dir, 'ap.json'), 'utf8'), /dmNote/);
  });
});

test('weekly quota report waits for Roblox instead of being lost', async () => {
  const w = world('hl');
  const H = R('addons/highlights.js');
  const { AddonState } = R('addons/state.js');
  w.ctx.addonState = new AddonState(path.join(w.dir, 'st.json'));
  w.on('highlights', { channelId: '200000000000000020', day: '5', time: '12:00' });
  w.on('attendance', { reportChannelId: '200000000000000020', weeklyQuota: 1 });
  let ok = false;
  w.ctx.sessionLog = { items: [], topHosts: () => [], recent: () => [], running: () => [] };
  w.ctx.roblox.getRoles = async () => (ok ? [{ id: 3, name: 'Barista', rank: 10 }] : down());
  w.ctx.roblox.listRoleMembers = async () => ({ members: [{ userId: 11, username: 'jake' }], more: false });
  await quiet(async () => {
    assert.equal(await H.checkWeekly(w.ctx, w.client, T0), false);
    assert.equal(w.sent.length, 0);
    ok = true;
    assert.equal(await H.checkWeekly(w.ctx, w.client, T0 + MIN), true);
    assert.equal(await H.checkWeekly(w.ctx, w.client, T0 + 2 * MIN), false);
    assert.equal(w.sent.length, 2);
    assert.match(w.sent.join(), /highlights/);
    assert.match(w.sent.join(), /Weekly quota/);
  });
});
