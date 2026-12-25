const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const { DashboardUsers } = require(path.join(SRC, 'dashboardUsers.js'));
const { buildScorecards } = require(path.join(SRC, 'features', 'routes.js'));
const { playerTimeline } = require(path.join(SRC, 'dash', 'routes.js'));

const DAY = 86_400_000;

test('scorecards count each staff member\'s month and flag who has gone quiet', () => {
  const now = Date.now();
  const users = new DashboardUsers(path.join(tmpDir('score'), 'u.json'), { ownerName: 'Owner', ownerPassword: 'owner-password-1' });
  users.add('amy', 'amy-password-11', ['ranks'], 'Owner', { id: 77, name: 'AmyRbx', verified: true });
  users.add('bob', 'bob-password-11', ['ranks'], 'Owner', { id: 88, name: 'BobRbx', verified: true });
  users.add('cat', 'cat-password-11', ['ranks'], 'Owner', { id: 99, name: 'CatRbx', verified: true });
  const ctx = {
    botLog: { items: [{ at: now - DAY, by: 'AmyRbx', action: 'Banned', kind: 'ban' }, { at: now - 2 * DAY, by: 'amy', action: 'Kick', kind: 'kick' }, { at: now - 40 * DAY, by: 'BobRbx', action: 'old', kind: 'ban' }] },
    sessionLog: { items: [{ at: now - 3 * DAY, type: 'shift', host: { id: 88, name: 'BobRbx' } }] },
    loa: { activeFor: (id) => (Number(id) === 99 ? { id: 'x' } : null) },
    links: { findByRoblox: () => null },
  };
  const r = buildScorecards({ ctx, users, sessions: new Map(), activity: () => [{ at: now - DAY, who: 'amy', what: 'x' }] }, now);
  const row = (n) => r.rows.find((x) => x.name === n);
  assert.deepEqual([row('amy').modActions, row('amy').dashActions, row('amy').hosted, row('amy').quiet], [2, 1, 0, false]);
  assert.deepEqual([row('bob').hosted, row('bob').modActions, row('bob').quiet], [1, 0, false], 'old log entries are not counted');
  assert.equal(row('cat').quiet, false, 'on leave is never quiet');
  assert.equal(row('cat').onLeave, true);
  assert.ok(!r.rows.some((x) => x.name === 'Owner'), 'the owner is not scored');
});

test('a player\'s timeline mixes history, strikes, the Bot log and sessions, newest first', () => {
  const now = Date.now();
  const ctx = {
    history: { list: () => [{ at: now - 5 * DAY, action: 'Promoted', details: 'A → B', moderatorTag: 'amy' }, { at: now - 4 * DAY, action: 'Staff note', reason: 'Helpful', moderatorTag: 'bob' }] },
    strikes: { list: () => [{ at: now - 3 * DAY, reason: 'Late', moderatorTag: 'amy' }] },
    botLog: { items: [{ at: now - DAY, action: 'Roblox group: banned', target: '@Sam\nID 55', by: 'amy' }, { at: now - DAY, action: 'Other', target: '@Someone\nID 66' }] },
    sessionLog: { items: [{ at: now - 2 * DAY, type: 'training', host: { id: 55, name: 'Sam' } }] },
  };
  const t = playerTimeline(ctx, 55, 'Sam');
  assert.deepEqual(t.map((x) => x.kind), ['log', 'session', 'strike', 'note', 'action']);
  assert.match(t[0].text, /banned/);
});

test('the weekly report lists what needs fixing', () => {
  const R = require(path.join(SRC, 'more', 'reports.js'));
  const state = { health: { cookie: false, apikey: true }, gamewatch: { problems: ['a', 'b'] }, backupCopy: { ok: true } };
  const root = { addonState: { get: (k, d) => (k in state ? state[k] : d) } };
  const p = R.weeklyProblems(root);
  assert.equal(p.length, 2);
  assert.match(p[0], /cookie/);
  assert.match(p[1], /2 problems/);
  assert.deepEqual(R.weeklyProblems({ addonState: { get: (k, d) => d } }), []);
});
