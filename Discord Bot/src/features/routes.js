'use strict';

/**
 * Dashboard routes for the v22 features. Called by dashboard.js for any /api/ route
 * it doesn't handle itself. Returns undefined when the route isn't one of these.
 */

const crypto = require('node:crypto');
const { UserError } = require('../errors');
const { otpauthUrl } = require('./security');
const { TOPICS } = require('./push');
const { buildStats } = require('./stats');
const { findUser } = require('../robloxActions');
const { COLORS, buildLogEmbed, postLog, robloxName } = require('../util');

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');

async function handle(route, POST, env) {
  const { ctx, account, reply, readJson, req } = env;
  const body = POST ? await readJson(req) : {};
  const h = HANDLERS[route];
  if (!h) return undefined;
  await h(env, body, POST, reply);
  return true; // handled (the reply has been sent)
}

const need = (env, ...perms) => {
  if (!perms.some((p) => env.can(env.account, p))) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
};

// ------------------------------------------------------------ two-step login

async function twoStep(env, body, POST, reply) {
  const { ctx, account, users, record } = env;
  const sec = ctx.security;
  if (!POST) return reply(200, { on: sec.hasTwoStep(account.name), backupLeft: sec.backupLeft(account.name) });
  const op = str(body.op, 20);
  if (op === 'begin') {
    if (sec.hasTwoStep(account.name)) throw new UserError('Two-step login is already on.');
    const secret = sec.begin(account.name);
    const issuer = (await Promise.resolve(ctx.roblox.getGroupInfo ? ctx.roblox.getGroupInfo().catch(() => null) : null)) || {};
    const url = otpauthUrl(secret, account.name, `${issuer.name || 'Staff'} dashboard`);
    const qr = await require('qrcode').toDataURL(url, { margin: 1, width: 220 });
    return reply(200, { secret: secret.replace(/(.{4})/g, '$1 ').trim(), url, qr });
  }
  if (op === 'confirm') {
    const codes = sec.confirm(account.name, body.code);
    record(account.name, 'Two-step login turned on');
    return reply(200, { ok: true, codes, message: 'Two-step login is on. Save your backup codes somewhere safe.' });
  }
  if (op === 'newcodes') {
    if (!sec.verify(account.name, body.code).ok) throw new UserError("That code isn't right.");
    const codes = sec.newBackupCodes(account.name);
    record(account.name, 'New backup codes made');
    return reply(200, { ok: true, codes });
  }
  if (op === 'off') {
    if (!users.check(account.name, body.password)) throw new UserError('Type your password to turn two-step login off.');
    if (!sec.verify(account.name, body.code).ok) throw new UserError("That code isn't right. Type the newest 6-digit code from your app (or a backup code).");
    sec.turnOff(account.name);
    record(account.name, 'Two-step login turned off');
    return reply(200, { ok: true, message: 'Two-step login is off.' });
  }
  if (op === 'reset') {
    // An admin turning it off for someone who lost their phone (never the owner's own).
    need(env, 'accounts');
    const target = users.get(str(body.name, 40));
    if (!target) throw new UserError('There is no account with that name.');
    if (target.owner) throw new UserError("The owner's two-step login can only be turned off by the owner, in My account.");
    sec.turnOff(target.name);
    env.endSessionsOf(target.name);
    record(account.name, 'Two-step login reset', target.name);
    return reply(200, { ok: true, message: `Two-step login is off for ${target.name}, and they were logged out everywhere. They can turn it on again in My account.` });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ devices

async function devices(env, body, POST, reply) {
  const { ctx, account, sessions, saveSessions, session, record } = env;
  const mine = [...sessions.entries()].filter(([, s]) => s.user.toLowerCase() === account.name.toLowerCase());
  if (!POST) {
    return reply(200, {
      devices: mine.map(([k, s]) => ({ id: k.slice(0, 16), device: s.device || 'Unknown device', created: s.created || null, lastSeen: s.lastSeen || null, current: k === session.key })).sort((a, b) => Number(b.current) - Number(a.current) || (b.lastSeen || 0) - (a.lastSeen || 0)),
      twoStep: ctx.security.hasTwoStep(account.name),
    });
  }
  const op = str(body.op, 20);
  if (op === 'signout') {
    const hit = mine.find(([k]) => k.slice(0, 16) === str(body.id, 16));
    if (!hit) throw new UserError('That device is already signed out.');
    if (hit[0] === session.key) throw new UserError('That is this device. Use Log out instead.');
    sessions.delete(hit[0]);
    saveSessions();
    record(account.name, 'Signed out a device', hit[1].device || '');
    return reply(200, { ok: true, message: `Signed out ${hit[1].device || 'that device'}.` });
  }
  if (op === 'others') {
    let n = 0;
    for (const [k] of mine) {
      if (k !== session.key) {
        sessions.delete(k);
        n += 1;
      }
    }
    saveSessions();
    record(account.name, 'Signed out other devices', String(n));
    return reply(200, { ok: true, message: n ? `Signed out ${n} other device${n === 1 ? '' : 's'}.` : 'No other devices were logged in.' });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ promotion requests

async function promotions(env, body, POST, reply) {
  const { ctx, account, client, record, runAction } = env;
  const isManager = env.can(account, 'ranks');
  const row = (x) => ({ ...x });
  if (!POST) {
    const roles = await ctx.roblox.getRoles().then((l) => l.filter((r) => r.rank > 0 && r.rank < 255).map((r) => ({ id: r.id, name: r.name, rank: r.rank })), () => []);
    const mineOnly = (x) => isManager || x.by.toLowerCase() === account.name.toLowerCase();
    return reply(200, { pending: ctx.promotions.pending().filter(mineOnly).map(row), recent: ctx.promotions.list().filter((x) => x.status !== 'pending').filter(mineOnly).slice(0, 30).map(row), roles, canDecide: isManager });
  }
  const op = str(body.op, 20);
  if (op === 'suggest') {
    const user = await findUser(ctx, str(body.user, 40));
    const m = await ctx.roblox.getMembership(user.id);
    if (!m) throw new UserError(`@${user.name} isn't in the group.`);
    const roles = await ctx.roblox.getRoles();
    const sorted = roles.filter((r) => r.rank > 0 && r.rank < 255).sort((a, b) => a.rank - b.rank);
    const to = body.toRoleId ? sorted.find((r) => String(r.id) === str(body.toRoleId, 20)) : sorted.find((r) => r.rank > m.rank);
    if (!to) throw new UserError(`There is no rank above ${m.name}.`);
    if (to.rank <= m.rank) throw new UserError(`Pick a rank above their current one (${m.name}).`);
    const reason = str(body.reason, 500);
    if (reason.length < 5) throw new UserError('Say why they deserve it.');
    const item = ctx.promotions.add({ robloxId: user.id, name: user.name, fromRank: m.rank, fromRankName: m.name, toRank: to.rank, toRankName: to.name, toRoleId: to.id, reason, by: account.name });
    record(account.name, 'Promotion suggested', `@${user.name}: ${m.name} → ${to.name}`);
    require('./index').notifyStaff(ctx, 'promotions', { title: 'Promotion request', body: `${account.name}: @${user.name} → ${to.name}`, url: '/#promotions' });
    return reply(200, { ok: true, message: `Sent: @${user.name} for ${to.name}. A manager will approve or deny it.`, item });
  }
  if (op === 'decide') {
    need(env, 'ranks');
    const approve = body.approve === true;
    const item = ctx.promotions.decide(str(body.id, 20), approve, account.name, str(body.note, 300));
    if (!approve) {
      record(account.name, 'Promotion request denied', `@${item.name} → ${item.toRankName}`);
      return reply(200, { ok: true, message: `Denied: @${item.name} for ${item.toRankName}.` });
    }
    try {
      const message = await runAction(ctx, client, { action: 'setrank', user: String(item.robloxId), roleId: String(item.toRoleId), reason: `Promotion request by ${item.by}: ${item.reason}`.slice(0, 500) }, account);
      record(account.name, 'Promotion request approved', message);
      return reply(200, { ok: true, message: `Approved. ${message}` });
    } catch (err) {
      ctx.promotions.reopen(item.id); // still waiting, so it can be tried again
      throw err;
    }
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ ban appeals

async function banAppeals(env, body, POST, reply) {
  const { ctx, account, client, record } = env;
  const appeals = require('../more/appeals');
  const perms = Object.values(appeals.TYPES).map((t) => t.perm);
  need(env, 'lists', ...perms);
  if (!POST) {
    const on = Boolean(ctx.addons && ctx.addons.enabled('appeals'));
    return reply(200, { on, ...appeals.forAccount(ctx, (p) => env.can(account, p)) });
  }
  if (str(body.op, 20) !== 'decide') throw new UserError('Unknown change.');
  const item = appeals.list(ctx).find((a) => a.id === Number(body.id));
  if (!item) throw new UserError('That appeal no longer exists.');
  need(env, appeals.TYPES[item.type].perm);
  const accept = body.accept === true;
  const r = await appeals.decideAppeal(ctx, client, item.id, accept, { by: account.name, note: str(body.note, 900) });
  const who = item.robloxName ? `@${item.robloxName}` : item.discordName;
  record(account.name, accept ? 'Ban appeal accepted' : 'Ban appeal denied', `#${item.id} ${appeals.TYPES[item.type].label}: ${who}${r.done ? ` · ${r.done}` : ''}${item.note ? ` · “${item.note}”` : ''}`);
  return reply(200, { ok: true, message: `${accept ? 'Accepted' : 'Denied'} appeal #${item.id} (${who}).${r.done ? ` ${r.done}` : ''}${r.told ? ' They were sent a DM.' : " They couldn't be DMed (their DMs are off)."}` });
}

// ------------------------------------------------------------ training records

async function training(env, body, POST, reply) {
  const { ctx, account, record } = env;
  const t = ctx.training;
  if (!POST) {
    need(env, 'lists', 'ranks', 'host');
    return reply(200, { types: t.types, requireToHost: t.requireToHost, people: t.everyone(), canEdit: env.can(account, 'ranks'), canSetup: env.can(account, 'accounts') });
  }
  const op = str(body.op, 20);
  if (op === 'add') {
    need(env, 'ranks');
    const user = await findUser(ctx, str(body.user, 40));
    const training = str(body.training, 40);
    t.add(user.id, user.name, training, account.roblox ? account.roblox.name : account.name, str(body.note, 200));
    record(account.name, 'Training recorded', `@${user.name}: ${training}`);
    return reply(200, { ok: true, message: `@${user.name} has passed ${training}.` });
  }
  if (op === 'remove') {
    need(env, 'ranks');
    const training = str(body.training, 40);
    if (!t.remove(str(body.robloxId, 20), training)) throw new UserError('That record was already removed.');
    record(account.name, 'Training record removed', `${str(body.robloxId, 20)}: ${training}`);
    return reply(200, { ok: true, message: `Removed ${training}.` });
  }
  if (op === 'types') {
    need(env, 'accounts');
    t.setTypes(body.types);
    record(account.name, 'Training list changed', t.types.join(', '));
    return reply(200, { ok: true, message: 'Saved the list of trainings.' });
  }
  if (op === 'require') {
    need(env, 'accounts');
    t.setRequireToHost(str(body.training, 40));
    record(account.name, 'Hosting requirement changed', t.requireToHost || 'none');
    return reply(200, { ok: true, message: t.requireToHost ? `Only people with ${t.requireToHost} can host or claim the Host spot now.` : 'Anyone with a host role can host again.' });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ staff profile

async function staffProfile(env, body, POST, reply, url) {
  const { ctx } = env;
  need(env, 'lists', 'ranks');
  const user = await findUser(ctx, str(env.url.searchParams.get('q'), 40));
  const id = Number(user.id);
  const [membership, headshot] = await Promise.all([
    ctx.roblox.getMembership(id).catch(() => null),
    ctx.roblox.getHeadshot ? ctx.roblox.getHeadshot(id).catch(() => null) : null,
  ]);
  const history = ctx.history ? ctx.history.list(id).sort((a, b) => b.at - a.at) : [];
  const rankHistory = history.filter((e) => /promot|demot|rank|join request accepted|kicked/i.test(String(e.action || ''))).slice(0, 30).map((e) => ({ at: e.at, action: e.action, details: e.details || '', by: e.moderatorTag || '' }));
  const notes = history.filter((e) => /note/i.test(String(e.action || ''))).slice(0, 20).map((e) => ({ at: e.at, text: e.reason || e.details || '', by: e.moderatorTag || '' }));
  const sessionsAll = ctx.sessionLog ? ctx.sessionLog.items : [];
  const hosted = sessionsAll.filter((s) => s.host && Number(s.host.id) === id);
  const attended = sessionsAll.filter((s) => (s.attendance && s.attendance[id]) || (s.team && Object.values(s.team).some((p) => (Array.isArray(p) ? p.some((q) => q && Number(q.id) === id) : p && Number(p.id) === id))));
  const minutes = sessionsAll.reduce((n, s) => n + ((s.attendance && s.attendance[id] && s.attendance[id].minutes) || 0), 0);
  const strikes = ctx.strikes ? ctx.strikes.list(id).map((e) => ({ at: e.at, reason: e.reason || '', by: e.moderatorTag || '' })) : [];
  // strikes and actions this person gave (when they did them as themselves)
  let given = 0;
  for (const list of Object.values((ctx.history && ctx.history.data) || {})) for (const e of list) if (String(e.moderatorTag || '').toLowerCase() === user.name.toLowerCase()) given += 1;
  const leave = ctx.loa ? ctx.loa.list().filter((x) => Number(x.robloxId) === id).slice(0, 10).map((x) => ({ start: x.start, end: x.end, status: x.status, reason: x.reason })) : [];
  let quota = null;
  if (ctx.addons && ctx.addons.enabled('attendance')) {
    const r = await require('../addons/attendance').weeklyReport(ctx).catch(() => null);
    const row = r ? r.rows.find((x) => Number(x.id) === id) : null;
    if (row) quota = { sessions: row.sessions, hosted: row.hosted, minutes: row.minutes, status: row.status, needed: r.quota };
  }
  return reply(200, {
    user: { id, name: user.name, displayName: user.displayName, headshot: typeof headshot === 'string' ? headshot : null },
    rank: membership ? { name: membership.name, rank: membership.rank } : null,
    rankHistory,
    sessions: { hosted: hosted.length, attended: attended.length, minutes: Math.round(minutes), lastHosted: hosted.length ? hosted[hosted.length - 1].at : null, lastAttended: attended.length ? attended[attended.length - 1].at : null },
    quota,
    strikes,
    actionsGiven: given,
    notes,
    leave,
    training: ctx.training ? ctx.training.list(id) : [],
    promotions: ctx.promotions ? ctx.promotions.forUser(id).slice(0, 10) : [],
    discordLinked: Boolean(ctx.links && ctx.links.findByRoblox(id)),
    extra: staffExtra(ctx, id),
  });
}

/** v25 staff details for the profile: kudos, mentor, languages, availability, no-shows, knowledge checks. */
function staffExtra(ctx, id) {
  try {
    const { people, C } = require('../staffplus');
    const store = C.sp(ctx);
    const discordId = C.discordOf(C.rootOf(ctx), id);
    const p = store.people[String(id)] || {};
    const m = store.mentors[String(id)];
    const mentees = Object.values(store.mentors).filter((x) => Number(x.mentorId) === id).map((x) => x.menteeName);
    const quiz = discordId ? store.answers[discordId] : null;
    return {
      kudos: people.kudosFor(ctx, id, discordId, 0).slice(-5).reverse().map((k) => ({ at: k.at, from: k.fromName, reason: k.reason })),
      kudosCount: people.kudosFor(ctx, id, discordId, 0).length,
      mentor: m && m.mentorName ? m.mentorName : '',
      mentees,
      languages: p.languages || [],
      timezone: p.timezone || '',
      availability: p.availability ? people.availabilityText(p.availability) : '',
      noShows: store.noShows.filter((n) => n.robloxId === id).length,
      quiz: quiz ? { right: quiz.right, total: quiz.right + quiz.wrong } : null,
      streak: people.dayStreak(ctx, id),
    };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ inactivity

async function inactive(env, body, POST, reply) {
  const { ctx } = env;
  need(env, 'ranks', 'strikes');
  if (!ctx.addons.enabled('attendance')) return reply(200, { on: false, rows: [] });
  const r = await require('../addons/attendance').weeklyReport(ctx);
  const rows = r.rows.filter((x) => (r.quota > 0 ? x.status === 'short' : x.sessions === 0 && !x.leave));
  return reply(200, { on: true, quota: r.quota, rows, canDemote: env.can(env.account, 'ranks'), canWarn: env.can(env.account, 'strikes') });
}

// ------------------------------------------------------------ v50: staff scorecards

const QUIET_DAYS = 14;

/** Each staff account's last 30 days: sessions hosted, moderation actions, dashboard actions, last active, leave. */
function buildScorecards(env, now = Date.now()) {
  const { ctx, users, sessions } = env;
  const root = ctx.rootCtx || ctx;
  const from = now - 30 * 86_400_000;
  const log = root.botLog && Array.isArray(root.botLog.items) ? root.botLog.items.filter((x) => x.at >= from) : [];
  const acts = typeof env.activity === 'function' ? (env.activity() || []).filter((x) => x.at >= from) : [];
  const sess = ctx.sessionLog && Array.isArray(ctx.sessionLog.items) ? ctx.sessionLog.items.filter((x) => (x.at || 0) >= from) : [];
  const seen = {};
  for (const s of sessions ? sessions.values() : []) {
    const k = String(s.user || '').toLowerCase();
    seen[k] = Math.max(seen[k] || 0, s.lastActive || s.lastSeen || 0);
  }
  const rows = [];
  for (const a of users.list()) {
    const acc = users.get(a.name);
    if (!acc || !acc.enabled || acc.owner) continue;
    const names = [acc.name, acc.roblox && acc.roblox.name].filter(Boolean).map((x) => String(x).toLowerCase());
    const robloxId = acc.roblox && acc.roblox.id ? String(acc.roblox.id) : '';
    const discordId = acc.discordId || (robloxId && root.links && root.links.findByRoblox ? root.links.findByRoblox(robloxId) : '') || '';
    const byMe = (by) => {
      const t = String(by || '').toLowerCase();
      return names.some((n) => t === n || t.startsWith(`${n} `) || t.includes(`@${n}`) || t.includes(`(${n})`)) || (discordId && t.includes(String(discordId)));
    };
    const myLog = log.filter((x) => byMe(x.by) && x.kind !== 'info');
    const myActs = acts.filter((x) => String(x.who).toLowerCase() === acc.name.toLowerCase());
    const hosted = sess.filter((s) => s.host && ((robloxId && String(s.host.id) === robloxId) || names.includes(String(s.host.name || '').toLowerCase())));
    const last = Math.max(seen[acc.name.toLowerCase()] || 0, ...myLog.map((x) => x.at), ...myActs.map((x) => x.at), ...hosted.map((x) => x.at || 0), 0);
    let leave = null;
    try { leave = robloxId && ctx.loa && typeof ctx.loa.activeFor === 'function' ? ctx.loa.activeFor(robloxId, now, now) : null; } catch { leave = null; }
    const quiet = !leave && (!last || now - last > QUIET_DAYS * 86_400_000);
    rows.push({ name: acc.name, roblox: acc.roblox ? acc.roblox.name : '', hosted: hosted.length, modActions: myLog.length, dashActions: myActs.length, lastActive: last || null, onLeave: Boolean(leave), quiet });
  }
  rows.sort((a, b) => Number(b.quiet) - Number(a.quiet) || (b.hosted + b.modActions + b.dashActions) - (a.hosted + a.modActions + a.dashActions));
  return { rows, quietDays: QUIET_DAYS };
}

async function scorecards(env, body, POST, reply) {
  need(env, 'accounts', 'ranks');
  if (POST) throw new UserError('This page only shows the scorecards.');
  return reply(200, buildScorecards(env));
}

// ------------------------------------------------------------ scheduled announcements

async function scheduled(env, body, POST, reply) {
  const { ctx, account, record, sGuildId } = env;
  need(env, 'announce');
  if (!POST) {
    return reply(200, { items: ctx.scheduled.list().slice(0, 60), games: [ctx.config.universeId, ...(ctx.config.gameUniverseIds || [])].filter(Boolean).map(String) });
  }
  const op = str(body.op, 20);
  if (op === 'add') {
    const item = ctx.scheduled.add({ at: Number(body.at), title: str(body.title, 200), message: str(body.message, 1800), discord: body.discord === true, discordChannelId: str(body.channelId, 25), guildId: sGuildId, game: body.game === true, universeId: str(body.universeId, 20), shout: body.shout === true, by: account.name });
    record(account.name, 'Announcement scheduled', `${new Date(item.at).toLocaleString('en-GB')}: ${item.message.slice(0, 120)}`);
    return reply(200, { ok: true, message: `Scheduled for ${new Date(item.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` });
  }
  if (op === 'cancel') {
    const item = ctx.scheduled.cancel(str(body.id, 20));
    record(account.name, 'Scheduled announcement cancelled', item.message.slice(0, 120));
    return reply(200, { ok: true, message: 'Cancelled.' });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ stats

async function stats(env, body, POST, reply) {
  const { owner } = require('../extras');
  // Robux sales: the owner and admins only (the Staff accounts permission), as the add-on says
  const money = Boolean(env.account && (env.account.owner || env.can(env.account, 'accounts')));
  const sales = money && env.ctx.addons && env.ctx.addons.enabled('sales') ? owner.salesSummary(env.ctx) : null;
  const orders = await require('../more/live').ordersByDay(env.ctx).catch(() => null);
  return reply(200, { ...buildStats(env.ctx), sales, orders: orders && orders.days.some((d) => d.paid || d.done) ? orders : null });
}

// ------------------------------------------------------------ phone notifications

async function push(env, body, POST, reply) {
  const { ctx, account, record } = env;
  const allowedTopics = Object.entries(TOPICS).filter(([, t]) => !t.perm || [].concat(t.perm).some((p) => env.can(account, p))).map(([key, t]) => ({ key, label: t.label }));
  if (!POST) return reply(200, { publicKey: ctx.push.publicKey(), topics: allowedTopics, devices: ctx.push.forAccount(account.name).map((s) => ({ endpoint: s.endpoint, device: s.device, topics: s.topics })), quiet: (ctx.push.quiet || {})[String(account.name).toLowerCase()] || null });
  if (str(body.op, 20) === 'quiet') {
    const q = ctx.push.setQuiet(account.name, str(body.from, 5), str(body.to, 5));
    return reply(200, { ok: true, message: q ? `Quiet hours: ${q.from} to ${q.to} (UK time).` : 'Quiet hours are off.' });
  }
  const op = str(body.op, 20);
  const keys = allowedTopics.map((t) => t.key);
  if (op === 'subscribe') {
    ctx.push.subscribe(account.name, body.subscription, (Array.isArray(body.topics) ? body.topics : keys).filter((t) => keys.includes(t)), str(body.device, 60));
    record(account.name, 'Phone notifications turned on', str(body.device, 60));
    return reply(200, { ok: true, message: 'Notifications are on for this device.' });
  }
  if (op === 'topics') {
    ctx.push.setTopics(account.name, str(body.endpoint, 1000), (Array.isArray(body.topics) ? body.topics : []).filter((t) => keys.includes(t)));
    return reply(200, { ok: true, message: 'Saved.' });
  }
  if (op === 'unsubscribe') {
    ctx.push.unsubscribe(str(body.endpoint, 1000));
    return reply(200, { ok: true, message: 'Notifications are off for this device.' });
  }
  if (op === 'test') {
    const sent = await ctx.push.notify(allowedTopics[0] ? allowedTopics[0].key : 'logins', { title: 'Test notification', body: 'Notifications are working.', url: '/#account' }, { only: account.name, allowed: () => true });
    if (!sent) throw new UserError("Couldn't send one. Turn notifications on for this device first.");
    return reply(200, { ok: true, message: 'Sent. It should pop up in a few seconds.' });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ undo

async function undo(env, body, POST, reply) {
  const { ctx, account, client, record } = env;
  if (!POST) throw new UserError('Not found');
  // v50: from the Bot log (7 days, needs the permission for that kind of action)
  let item;
  if (body.fromLog === true) {
    const U = require('./undo');
    const peek = ctx.undo.items.get(str(body.id, 20));
    if (!peek || peek.used) throw new UserError('That has already been undone, or is too old to undo (7 days).');
    if (!env.can(account, U.UNDO_PERM[peek.kind])) throw new UserError("Your dashboard account doesn't have permission to undo that.");
    item = ctx.undo.takeForLog(str(body.id, 20));
    if (!item) throw new UserError('That is too old to undo (7 days).');
    if (str(body.reason, 300)) item = { ...item, label: `${item.label} · ${str(body.reason, 300)}` };
  } else {
    item = ctx.undo.take(account.name, str(body.id, 20));
  }
  if (!item) throw new UserError('Too late to undo that (it only works for 5 minutes).');
  const by = account.roblox ? account.roblox.name : account.name;
  const d = item.data;
  const undoId = str(body.id, 20);
  // v50.1: an undo that fails (Roblox down, cookie expired...) can be tried again. One that can
  // never work (the rank changed since, the strike is gone) stays used.
  const final = (message) => Object.assign(new UserError(message), { final: true });
  let message;
  let action;
  try {
    if (item.kind === 'rank') {
      const { assertManageable, assertAssignable } = require('../robloxActions');
      const [role, bot] = await Promise.all([ctx.roblox.getMembership(d.userId), ctx.roblox.getBotStanding()]);
      const target = { user: { id: d.userId, name: d.name }, role, bot };
      if (!target.role) throw final(`@${d.name} isn't in the group any more, so the rank change wasn't undone.`);
      if (d.toRoleId != null && String(target.role.id) !== String(d.toRoleId)) {
        throw final(`@${d.name}'s rank has changed since (now ${target.role.name}), so this wasn't undone. Change their rank with Ranks instead.`);
      }
      assertManageable(ctx, target);
      const old = (await ctx.roblox.getRoles()).find((r) => String(r.id) === String(d.roleId));
      if (!old) throw final(`The ${d.roleName} rank doesn't exist any more, so the rank change wasn't undone.`);
      assertAssignable(ctx, target, old);
      await ctx.roblox.setRole(d.userId, d.roleId);
      message = `@${d.name} is back to ${d.roleName}.`;
      action = 'Rank change undone';
    } else if (item.kind === 'groupban') {
      await ctx.roblox.unban(d.userId);
      if (ctx.tempBans) ctx.tempBans.remove(d.userId);
      message = `@${d.name} is no longer banned from the group.`;
      action = 'Group ban undone';
    } else if (item.kind === 'strike') {
      let removed = 0;
      ctx.strikes.removeWhere(d.userId, (e) => {
        if (removed || e.at < d.at || e.moderatorId !== d.byId) return false;
        removed += 1;
        return true;
      });
      if (!removed) throw final('That strike was already removed.');
      message = `Removed the strike from @${d.name}.`;
      action = 'Strike undone';
    } else if (item.kind === 'gameban') {
      const now = await ctx.cloud.getRestriction(d.userId);
      if (!now.banned) throw final(`@${d.name} isn't banned from the game any more.`);
      if (now.startedAt && now.startedAt > item.at + 2 * 60_000) throw final(`@${d.name} has been banned from the game again since, so this wasn't undone.`);
      await ctx.cloud.setRestriction(d.userId, { active: false });
      message = `@${d.name} can join the game again.`;
      action = 'Game ban undone';
    } else {
      throw final("That can't be undone.");
    }
  } catch (err) {
    if (!err.final) {
      const saved = ctx.undo.items.get(undoId);
      if (saved && saved.used) { delete saved.used; ctx.undo.save(); }
    }
    throw err;
  }
  if (ctx.history) ctx.history.add(d.userId, { action, details: item.label, name: d.name, moderatorId: `dashboard:${account.name.toLowerCase()}`, moderatorTag: by });
  await postLog(client, ctx.config, buildLogEmbed({ action: `Roblox: ${action.toLowerCase()}`, target: `${robloxName({ id: d.userId, name: d.name })}\nID ${d.userId}`, by, color: COLORS.ok })).catch(() => {});
  record(account.name, 'Undo', message);
  return reply(200, { ok: true, message: `Undone. ${message}` });
}

// ------------------------------------------------------------ export to a spreadsheet (CSV)

/** One CSV cell. Cells that start like a formula get a ' so spreadsheets show them as text. */
function cell(v) {
  let t = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
const csv = (header, rows) => `\uFEFF${[header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`; // the BOM makes Excel read it as UTF-8
const iso = (ms) => (ms ? new Date(ms).toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

const EXPORTS = {
  history: { perm: ['lists'], label: 'history', build: (ctx) => {
    const rows = [];
    for (const [id, list] of Object.entries((ctx.history && ctx.history.data) || {})) for (const e of list) rows.push([iso(e.at), id, e.name || '', e.action || '', e.details || '', e.reason || '', e.moderatorTag || '']);
    rows.sort((a, b) => (a[0] < b[0] ? 1 : -1));
    return csv(['When', 'Roblox ID', 'Username', 'Action', 'Details', 'Reason', 'By'], rows);
  } },
  strikes: { perm: ['lists', 'strikes'], label: 'strikes', build: (ctx) => {
    const rows = [];
    for (const [id, list] of Object.entries((ctx.strikes && ctx.strikes.data) || {})) for (const e of list) rows.push([iso(e.at), id, e.name || '', e.reason || '', e.moderatorTag || '']);
    return csv(['When', 'Roblox ID', 'Username', 'Reason', 'By'], rows);
  } },
  sessions: { perm: ['lists', 'host', 'ranks'], label: 'shifts-and-training', build: (ctx) => {
    const rows = ((ctx.sessionLog && ctx.sessionLog.items) || []).slice().reverse().map((x) => {
      const team = x.team ? [x.team.cohost && `co-host ${x.team.cohost.name}`, ...(x.team.helpers || []).map((h) => `helper ${h.name}`)].filter(Boolean).join('; ') : '';
      const att = Object.values(x.attendance || {}).map((a) => `${a.name} (${a.minutes}m)`).join('; ');
      return [iso(x.at), x.type, x.host ? x.host.name : '', team, att, x.endedAt ? iso(x.endedAt) : '', x.note || ''];
    });
    return csv(['Started', 'Type', 'Host', 'Team', 'In the game (minutes)', 'Concluded', 'Note'], rows);
  } },
  attendance: { perm: ['lists', 'host', 'ranks'], label: 'weekly-activity', build: async (ctx) => {
    if (!ctx.addons.enabled('attendance')) throw new UserError('Switch on the Shift attendance add-on to export weekly activity.');
    const r = await require('../addons/attendance').weeklyReport(ctx);
    return csv(['Username', 'Roblox ID', 'Rank', 'Sessions this week', 'Quota', 'Hosted', 'Minutes in game', 'Status', 'On leave until'], r.rows.map((x) => [x.name, x.id, x.roleName, x.sessions, r.quota || '', x.hosted, x.minutes, x.status, x.leave ? iso(x.leave.until) : '']));
  } },
  watchlist: { perm: ['lists', 'strikes'], label: 'watchlist', build: (ctx) => csv(['Added', 'Roblox ID', 'Username', 'Reason', 'Added by'], ctx.watchlist ? ctx.watchlist.list().map((w) => [iso(w.at), w.userId, w.name, w.reason, w.by]) : []) },
  promotions: { perm: ['lists', 'ranks'], label: 'promotion-requests', build: (ctx) => csv(['Suggested', 'Username', 'Roblox ID', 'From', 'To', 'Reason', 'Suggested by', 'Status', 'Decided by', 'Note'], ctx.promotions.list().map((x) => [iso(x.created), x.name, x.robloxId, x.fromRankName, x.toRankName, x.reason, x.by, x.status, x.decidedBy || '', x.note || ''])) },
  training: { perm: ['lists', 'ranks', 'host'], label: 'training', build: (ctx) => {
    const rows = [];
    for (const p of ctx.training.everyone()) for (const r of ctx.training.list(p.robloxId)) rows.push([p.name, p.robloxId, r.training, iso(r.at), r.by, r.note || '']);
    return csv(['Username', 'Roblox ID', 'Training', 'When', 'By', 'Note'], rows);
  } },
};

async function exportCsv(env, body, POST, reply) {
  const type = str(env.url.searchParams.get('type'), 20);
  const ex = EXPORTS[type];
  if (!ex) throw new UserError('Pick what to download.');
  need(env, ...ex.perm);
  const text = await ex.build(env.ctx);
  const date = new Date().toISOString().slice(0, 10);
  env.record(env.account.name, 'Downloaded a spreadsheet', ex.label);
  return reply(200, text, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="admin-bot-${ex.label}-${date}.csv"` });
}

const HANDLERS = {
  '/api/export': exportCsv,
  '/api/2fa': twoStep,
  '/api/devices': devices,
  '/api/promotions': promotions,
  '/api/appeals': banAppeals,
  '/api/training': training,
  '/api/staffprofile': staffProfile,
  '/api/inactive': inactive,
  '/api/scorecards': scorecards,
  '/api/scheduled': scheduled,
  '/api/charts': stats,
  '/api/push': push,
  '/api/undo': undo,
  '/api/hub': (...a) => require('./hub').hub(...a),
  ...require('../plus/routes'), // v35
  ...require('../dash/routes'), // v36 (dashboard only)
  ...require('../big/routes'), // v42
  ...require('../team/routes'), // v43
  ...require('./botLogRoutes'), // v46
};

module.exports = { handle, HANDLERS, buildScorecards };
