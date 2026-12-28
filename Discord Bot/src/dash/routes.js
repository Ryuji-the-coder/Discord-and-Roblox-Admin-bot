'use strict';

/** v36 dashboard-only routes: personal look, to-do list, saved replies, notice, bell, calendar, trends, player profile, help. */

const fs = require('node:fs');
const path = require('node:path');
const { UserError } = require('../errors');

const DAY = 86_400_000;
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const anyPerm = (env, ...perms) => perms.some((p) => env.can(env.account, p));
const need = (env, ...perms) => {
  if (!anyPerm(env, ...perms)) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
};
const isOwner = (env) => Boolean(env.account && env.account.owner);
const appealsOf = (ctx) => require('../more/store').ms(ctx).appeals || [];
const plusOf = (ctx) => require('../plus/store').ps(ctx);

// ------------------------------------------------------------ my look (each account's own)

async function prefs(env, body, POST, reply) {
  const ex = env.extras;
  const me = env.account.name;
  if (!POST) {
    const p = ex.prefsOf(me);
    const n = ex.notice;
    return reply(200, { prefs: p, saved: Boolean(ex.prefs[me.toLowerCase()]), notice: n.text && n.at > (p.noticeSeen || 0) ? n : null, noticeNow: n.text ? n : null });
  }
  const op = str(body.op, 20);
  if (op === 'reset') return reply(200, { ok: true, prefs: ex.resetPrefs(me), message: 'Back to the normal look.' });
  if (op === 'seenNotice') return reply(200, { ok: true, prefs: ex.setPrefs(me, { noticeSeen: Number(body.at) || Date.now() }) });
  if (op !== 'set') throw new UserError('Unknown change.');
  return reply(200, { ok: true, prefs: ex.setPrefs(me, body.prefs || {}) });
}

// ------------------------------------------------------------ team to-do list

async function todos(env, body, POST, reply) {
  const ex = env.extras;
  const me = env.account.name;
  if (!POST) {
    const list = ex.todos.slice().sort((a, b) => Number(a.done) - Number(b.done) || (a.due || 9e15) - (b.due || 9e15) || a.at - b.at);
    return reply(200, { todos: list, me });
  }
  const op = str(body.op, 20);
  if (op === 'add') {
    const t = ex.addTodo({ text: body.text, who: body.who, due: body.due }, me);
    env.record(me, 'To-do added', t.text);
    return reply(200, { ok: true, message: 'Added.' });
  }
  const t = ex.todo(str(body.id, 20));
  if (op === 'toggle') {
    t.done = !t.done;
    t.doneBy = t.done ? me : null;
    t.doneAt = t.done ? Date.now() : null;
    ex.save();
    return reply(200, { ok: true, message: t.done ? 'Done! ✅' : 'Not done yet.' });
  }
  if (op === 'take') {
    t.who = t.who && t.who.toLowerCase() === me.toLowerCase() ? '' : me;
    ex.save();
    return reply(200, { ok: true, message: t.who ? "It's yours." : 'Unassigned.' });
  }
  if (op === 'remove') {
    if (t.by.toLowerCase() !== me.toLowerCase() && !isOwner(env) && !anyPerm(env, 'accounts')) throw new UserError('Only the person who added it (or an admin) can remove it.');
    ex.todos.splice(ex.todos.indexOf(t), 1);
    ex.save();
    env.record(me, 'To-do removed', t.text);
    return reply(200, { ok: true, message: 'Removed.' });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ saved replies (shared)

async function replies(env, body, POST, reply) {
  const ex = env.extras;
  if (!POST) return reply(200, { replies: ex.replies, canEdit: isOwner(env) || anyPerm(env, 'accounts', 'announce') });
  if (!isOwner(env)) need(env, 'accounts', 'announce');
  const op = str(body.op, 20);
  if (op === 'add') {
    const r = ex.addReply({ kind: str(body.kind, 10), text: body.text }, env.account.name);
    env.record(env.account.name, 'Saved reply added', `${r.kind}: ${r.text.slice(0, 80)}`);
    return reply(200, { ok: true, message: 'Saved.' });
  }
  if (op === 'remove') {
    ex.removeReply(str(body.id, 20));
    env.record(env.account.name, 'Saved reply removed', '');
    return reply(200, { ok: true, message: 'Removed.' });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ team notice + help setting (owner)

async function notice(env, body, POST, reply) {
  const ex = env.extras;
  if (!POST) return reply(200, { notice: ex.notice, helpForStaff: ex.helpForStaff, canEdit: isOwner(env) });
  if (!isOwner(env)) throw new UserError('Only the owner can change this.');
  if (str(body.op, 20) === 'help') {
    ex.helpForStaff = body.on === true;
    ex.save();
    env.record(env.account.name, ex.helpForStaff ? 'Help guide shown to staff' : 'Help guide hidden from staff', '');
    return reply(200, { ok: true, message: ex.helpForStaff ? 'Staff can now read the help guide.' : 'Only you can read the help guide now.' });
  }
  const n = ex.setNotice(body.text, env.account.name);
  env.record(env.account.name, n.text ? 'Team notice posted' : 'Team notice removed', n.text.slice(0, 120));
  return reply(200, { ok: true, message: n.text ? 'Posted. Everyone sees it next time they open the dashboard.' : 'Notice removed.' });
}

// ------------------------------------------------------------ notification bell

async function bell(env, body, POST, reply) {
  const { ctx, account } = env;
  const sctx = env.sctx || ctx;
  const items = [];
  const add = (key, label, count, page) => { if (count > 0) items.push({ key, label, count, page }); };
  const plus = plusOf(ctx);
  if (anyPerm(env, 'lists', 'gameban', 'groupban', 'discordtools')) add('appeals', 'Ban appeals waiting', appealsOf(ctx).filter((a) => a.status === 'open').length, 'appeals');
  const mine = (a) => a.status === 'waiting' && env.can(account, a.perm) && a.by.toLowerCase() !== account.name.toLowerCase();
  add('approvals', 'Actions waiting for your approval', plus.approvals.filter(mine).length, 'approvals');
  if (anyPerm(env, 'lists', 'discordtools')) add('bugs', 'Open bug reports', plus.bugs.filter((b) => b.status === 'open').length, 'bugs');
  if (anyPerm(env, 'ranks') && ctx.promotions && typeof ctx.promotions.pending === 'function') add('promotions', 'Promotion requests', ctx.promotions.pending().length, 'promotions');
  if (anyPerm(env, 'lists', 'discordtools') && sctx.tickets && Array.isArray(sctx.tickets.items)) add('tickets', 'Open tickets', sctx.tickets.items.filter((t) => t.status === 'open').length, 'apps');
  if (account.owner && env.users && typeof env.users.lockedNames === 'function') add('locked', 'Locked staff accounts', env.users.lockedNames().length, 'staff');
  const me = account.name.toLowerCase();
  add('todos', 'To-dos for you', env.extras.todos.filter((t) => !t.done && t.who && t.who.toLowerCase() === me).length, 'todo');
  return reply(200, { items, total: items.reduce((t, x) => t + x.count, 0) });
}

// ------------------------------------------------------------ calendar

async function calendar(env, body, POST, reply) {
  const { ctx, url } = env;
  const m = /^(\d{4})-(\d{2})$/.exec(url.searchParams.get('month') || '');
  const now = new Date();
  const year = m ? Number(m[1]) : now.getUTCFullYear();
  const month = m ? Number(m[2]) - 1 : now.getUTCMonth();
  const from = Date.UTC(year, month, 1) - DAY;
  const to = Date.UTC(year, month + 1, 1) + DAY;
  const out = [];
  const push = (kind, at, title, extra = {}) => { if (at >= from && at < to) out.push({ kind, at, title: String(title).slice(0, 120), ...extra }); };
  if (anyPerm(env, 'host', 'lists') && ctx.schedule && typeof ctx.schedule.list === 'function') {
    for (const s of ctx.schedule.list()) push('shift', s.at, `${s.type === 'training' ? 'Training' : 'Shift'}${s.host && s.host.name ? ` · ${s.host.name}` : ' · needs a host'}`);
  }
  try {
    const sp = require('../staffplus/common').sp(ctx);
    for (const e of sp.events || []) push('event', e.at, e.title);
  } catch {
    // staff plus not set up
  }
  const plus = plusOf(ctx);
  if (anyPerm(env, 'shutdown')) for (const r of plus.restarts.filter((x) => !x.done)) push('restart', r.at, `Game restart${r.repeat !== 'none' ? ` (${r.repeat})` : ''}`);
  if (anyPerm(env, 'announce')) for (const p of plus.partners) if (p.renew) push('partner', p.renew, `Partnership renewal: ${p.name}`);
  if (anyPerm(env, 'lists', 'host', 'ranks') && ctx.loa && Array.isArray(ctx.loa.items)) {
    for (const l of ctx.loa.items.filter((x) => x.status === 'approved' && x.end >= from && x.start < to)) {
      for (let d = Math.max(l.start, from); d <= Math.min(l.end, to - 1); d += DAY) push('leave', d, `On leave: ${l.name}`, { allDay: true });
    }
  }
  for (const t of env.extras.todos) if (t.due && !t.done) push('todo', t.due, `To-do: ${t.text}${t.who ? ` (${t.who})` : ''}`, { allDay: true });
  out.sort((a, b) => a.at - b.at);
  return reply(200, { year, month: month + 1, items: out.slice(0, 600) });
}

// ------------------------------------------------------------ trends

async function trends(env, body, POST, reply) {
  const { ctx } = env;
  need(env, 'lists', 'discordtools');
  const sctx = env.sctx || ctx;
  const weeks = 12;
  const now = Date.now();
  const start = now - weeks * 7 * DAY;
  const bucket = (list) => {
    const counts = Array(weeks).fill(0);
    for (const at of list) {
      if (!at || at < start || at > now) continue;
      counts[Math.min(weeks - 1, Math.floor((at - start) / (7 * DAY)))] += 1;
    }
    return counts.map((count, i) => ({ label: new Date(start + i * 7 * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' }), count }));
  };
  const series = [];
  const plus = plusOf(ctx);
  series.push({ key: 'cases', title: 'Moderation cases (Case numbers add-on)', weeks: bucket(plus.cases.items.map((c) => c.at)) });
  series.push({ key: 'appeals', title: 'Ban appeals', weeks: bucket(appealsOf(ctx).map((a) => a.at)) });
  series.push({ key: 'bugs', title: 'Bug reports', weeks: bucket(plus.bugs.map((b) => b.at)) });
  if (sctx.tickets && Array.isArray(sctx.tickets.items)) series.push({ key: 'tickets', title: 'Tickets opened', weeks: bucket(sctx.tickets.items.map((t) => t.created)) });
  for (const s of series) {
    const last4 = s.weeks.slice(-4).reduce((t, w) => t + w.count, 0);
    const prev4 = s.weeks.slice(-8, -4).reduce((t, w) => t + w.count, 0);
    s.change = prev4 ? Math.round(((last4 - prev4) / prev4) * 100) : null;
    s.last4 = last4;
  }
  return reply(200, { series });
}

// ------------------------------------------------------------ full player profile (extra parts)

async function playerExtra(env, body, POST, reply) {
  const { ctx, url } = env;
  need(env, 'lists');
  const id = Number(url.searchParams.get('id'));
  const name = str(url.searchParams.get('name') || '', 40);
  if (!id || !name) throw new UserError('Pick a player.');
  const sctx = env.sctx || ctx;
  const out = {};
  const plus = plusOf(ctx);
  const lower = name.toLowerCase();
  out.cases = plus.cases.items.filter((c) => String(c.target || '').toLowerCase().includes(lower) || String(c.target || '').includes(`(${id})`)).slice(-20).reverse();
  out.bugs = plus.bugs.filter((b) => (b.robloxName || '').toLowerCase() === lower).slice(-10).reverse().map((b) => ({ id: b.id, at: b.at, what: b.what, status: b.status }));
  out.appeals = appealsOf(ctx).filter((a) => Number(a.robloxId) === id).slice(-10).reverse().map((a) => ({ id: a.id, at: a.at, type: a.type, status: a.status, decidedBy: a.decidedBy || null }));
  const discordId = ctx.links && typeof ctx.links.findByRoblox === 'function' ? ctx.links.findByRoblox(id) : null;
  out.discordLinked = Boolean(discordId);
  if (discordId && sctx.tickets && Array.isArray(sctx.tickets.items)) out.tickets = sctx.tickets.items.filter((t) => t.discordId === String(discordId)).slice(-10).reverse().map((t) => ({ id: t.id, type: t.type, status: t.status, created: t.created, transcript: Boolean(t.transcript) }));
  const live = require('../more/live');
  const orders = await live.ordersByDay(ctx, 14).catch(() => null);
  if (orders) {
    const mine = (orders.staff || []).find((x) => Number(x.id) === id);
    out.ordersWeek = mine ? mine.orders : 0;
  }
  const practice = await live.practiceBest(ctx, id).catch(() => null);
  if (practice) out.practice = { best: practice.best, rounds: practice.rounds };
  return reply(200, out);
}

// ------------------------------------------------------------ help guide

async function help(env, body, POST, reply) {
  if (!isOwner(env) && !env.extras.helpForStaff) throw new UserError('The owner has not shared the help guide.');
  const file = path.join(__dirname, '..', '..', 'START-HERE.md');
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new UserError("The help guide (START-HERE.md) isn't in the bot folder.");
  }
  return reply(200, { text: text.slice(0, 400_000) });
}

// ------------------------------------------------------------ v37: sign-ins, team, notes, activity, system, links

const avatars = require('./avatars');

/** Owner: the sign-in log, and every account's signed-in devices (no IP addresses). */
async function signins(env, body, POST, reply) {
  if (!isOwner(env)) throw new UserError('Only the owner can see sign-ins.');
  const { users, sessions } = env;
  if (POST) {
    if (str(body.op, 20) !== 'signout') throw new UserError('Unknown change.');
    const name = str(body.name, 40);
    const acc = users.get(name);
    if (!acc) throw new UserError('That account no longer exists.');
    if (acc.owner) throw new UserError('Use "Sign out all other devices" for your own account.');
    const n = env.endSessionsOf(acc.name, `Signed out by ${env.account.name}`);
    env.record(env.account.name, 'Signed someone out', `${acc.name}: ${n} device${n === 1 ? '' : 's'}`);
    return reply(200, { ok: true, message: n ? `Signed ${acc.name} out of ${n} device${n === 1 ? '' : 's'}.` : `${acc.name} wasn't signed in anywhere.` });
  }
  const q = env.url.searchParams;
  const from = q.get('from') ? Date.parse(`${q.get('from')}T00:00:00`) : 0;
  const to = q.get('to') ? Date.parse(`${q.get('to')}T23:59:59`) : 0;
  const rows = env.signins.list({ who: str(q.get('who') || '', 40), kind: str(q.get('kind') || '', 10), from: Number.isFinite(from) ? from : 0, to: Number.isFinite(to) ? to : 0 });
  const now = Date.now();
  const active = {};
  for (const sess of sessions.values()) {
    if (sess.expiry < now) continue;
    const k = sess.user.toLowerCase();
    (active[k] = active[k] || []).push({ device: sess.device || 'Unknown device', ip: sess.ip || '', since: sess.created || null, lastSeen: sess.lastSeen || null });
  }
  const accounts = users.list().map((a) => ({ name: a.name, owner: users.isOwner(a.name), devices: (active[a.name.toLowerCase()] || []).sort((x, y) => (y.lastSeen || 0) - (x.lastSeen || 0)) }));
  return reply(200, { rows, accounts, kinds: require('./signins').KINDS, keepDays: require('./signins').KEEP_DAYS });
}

/** Everyone: the team (names, pictures, status, online now). */
async function team(env, body, POST, reply) {
  const { users, sessions, extras, ctx } = env;
  const now = Date.now();
  const seen = {};
  for (const sess of sessions.values()) {
    if (sess.expiry < now) continue;
    const k = sess.user.toLowerCase();
    seen[k] = Math.max(seen[k] || 0, sess.lastActive || sess.lastSeen || 0);
  }
  const out = [];
  for (const a of users.list()) {
    const acc = users.get(a.name);
    if (!acc || !acc.enabled) continue;
    const p = extras.prefsOf(acc.name);
    const last = seen[acc.name.toLowerCase()] || 0;
    out.push({
      name: acc.name,
      owner: Boolean(acc.owner),
      picture: await avatars.pictureFor(acc, p, ctx.roblox),
      status: p.status,
      statusText: p.statusText,
      online: Boolean(last && now - last < 5 * 60_000),
      lastSeen: last || null,
      roblox: acc.roblox ? acc.roblox.name : null,
      perms: acc.owner ? 'Owner' : `${acc.perms.length} permission${acc.perms.length === 1 ? '' : 's'}`,
    });
  }
  out.sort((x, y) => Number(y.online) - Number(x.online) || Number(y.owner) - Number(x.owner) || x.name.localeCompare(y.name));
  return reply(200, { team: out });
}

/** My picture choice and my status. */
async function me(env, body, POST, reply) {
  const { extras, account, ctx } = env;
  if (!POST) {
    const p = extras.prefsOf(account.name);
    return reply(200, { picture: await avatars.pictureFor(account, p, ctx.roblox), avatar: p.avatar, hasUpload: Boolean(avatars.fileOf(account.name)), robloxLinked: Boolean(account.roblox), status: p.status, statusText: p.statusText, whatsNew: p.seenVersion < require('./whatsnew').VERSION ? require('./whatsnew') : null });
  }
  const op = str(body.op, 20);
  if (op === 'avatar') {
    const want = str(body.avatar, 10);
    if (want === 'roblox' && !account.roblox) throw new UserError('Link your Roblox account first (My account > Your account).');
    if (want === 'upload' && !avatars.fileOf(account.name)) throw new UserError('Upload a picture first.');
    if (want === 'none') avatars.remove(account.name);
    extras.setPrefs(account.name, { avatar: want });
    return reply(200, { ok: true, message: want === 'none' ? 'Picture removed.' : 'Picture saved.' });
  }
  if (op === 'status') {
    extras.setPrefs(account.name, { status: str(body.status, 10), statusText: str(body.statusText, 60) });
    return reply(200, { ok: true, message: 'Status saved.' });
  }
  if (op === 'welcomeDone') {
    if (env.users && typeof env.users.setWelcome === 'function') env.users.setWelcome(account.name, false);
    return reply(200, { ok: true });
  }
  if (op === 'seenNews') {
    extras.setPrefs(account.name, { seenVersion: require('./whatsnew').VERSION });
    return reply(200, { ok: true });
  }
  throw new UserError('Unknown change.');
}

/** My private notes (only this account can read them). */
async function mynotes(env, body, POST, reply) {
  const key = env.account.name.toLowerCase();
  if (!POST) return reply(200, { text: env.extras.notes[key] || '' });
  env.extras.setNotes(env.account.name, typeof body.text === 'string' ? body.text : '');
  return reply(200, { ok: true, message: 'Notes saved.' });
}

/** Everything this account has done on the dashboard (from the Admin log). */
async function myactivity(env, body, POST, reply) {
  const adminLog = require('../features/adminLog');
  const rows = adminLog.filter(env.activity(), { who: env.account.name }).reverse().slice(0, 200).map((r) => ({ at: r.at, what: r.what, details: r.details || '', ok: r.ok !== false }));
  return reply(200, { rows });
}

/** Owner: how the bot and the Mac Mini are doing. */
async function system(env, body, POST, reply) {
  if (!isOwner(env)) throw new UserError('Only the owner can see this.');
  const os = require('node:os');
  const { DATA_DIR } = require('../listStore');
  const sizeOf = (dir) => {
    let total = 0;
    let files = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else { total += fs.statSync(f).size; files += 1; }
      }
    };
    try { walk(dir); } catch { /* folder missing */ }
    return { total, files };
  };
  const data = sizeOf(DATA_DIR);
  const backupsDir = path.join(DATA_DIR, '..', 'backups');
  let backups = [];
  try { backups = fs.readdirSync(backupsDir).filter((n) => !n.startsWith('.')).sort(); } catch { backups = []; }
  const disk = require('../plus/safety').diskFree(os.homedir());
  let version = '';
  try { version = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8')).version; } catch { version = ''; }
  return reply(200, {
    uptime: Math.round(process.uptime()),
    node: process.version,
    bot: version,
    dashboard: `v${require('./whatsnew').VERSION}`,
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    dataMb: Math.round((data.total / 1048576) * 10) / 10,
    dataFiles: data.files,
    backups: backups.length,
    lastBackup: backups.length ? backups[backups.length - 1] : null,
    diskFreeGb: disk ? Math.round((disk.free / 1024 ** 3) * 10) / 10 : null,
    diskTotalGb: disk ? Math.round((disk.total / 1024 ** 3) * 10) / 10 : null,
  });
}

/** Useful links on the home page (everyone sees them; the owner edits them). Login page message too. */
async function links(env, body, POST, reply) {
  const ex = env.extras;
  if (!POST) return reply(200, { links: ex.links, loginMessage: ex.loginMessage, canEdit: isOwner(env), notice: isOwner(env) ? noticeSeenBy(env) : null });
  if (!isOwner(env)) throw new UserError('Only the owner can change this.');
  if (str(body.op, 20) === 'login') {
    ex.setLoginMessage(body.text);
    env.record(env.account.name, 'Login page message changed', ex.loginMessage);
    return reply(200, { ok: true, message: ex.loginMessage ? 'Saved. It shows on the login page.' : 'Login page message removed.' });
  }
  const saved = ex.setLinks(body.links);
  env.record(env.account.name, 'Useful links changed', saved.map((l) => l.label).join(', '));
  return reply(200, { ok: true, message: 'Links saved.' });
}

/** Who has seen the current team notice. */
function noticeSeenBy(env) {
  const n = env.extras.notice;
  if (!n || !n.text) return null;
  const seen = [];
  const notYet = [];
  for (const a of env.users.list()) {
    if (env.users.isOwner(a.name)) continue;
    const acc = env.users.get(a.name);
    if (!acc || !acc.enabled) continue;
    (env.extras.prefsOf(a.name).noticeSeen >= n.at ? seen : notYet).push(a.name);
  }
  return { seen, notYet };
}

// ------------------------------------------------------------ v38: search everything, comments, online times, tour

/** One search across cases, tickets, appeals, bug reports, to-dos, partners and (owner) the Admin log. */
async function searchAll(env, body, POST, reply) {
  const { ctx, account } = env;
  const sctx = env.sctx || ctx;
  const q = str(env.url.searchParams.get('q') || '', 60).toLowerCase();
  if (q.length < 2) return reply(200, { groups: [] });
  // Every word must be found somewhere in the item (so "bob ban" finds bans of Bob)
  const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const has = (...vals) => { const text = vals.filter((v) => v !== undefined && v !== null).map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' ').toLowerCase(); return words.every((w) => text.includes(w)); };
  const LIMIT = env.url.searchParams.get('full') === '1' ? 40 : 8;
  const groups = [];
  const add = (key, title, page, items) => { if (items.length) groups.push({ key, title, page, items: items.slice(0, LIMIT), more: Math.max(0, items.length - LIMIT) }); };
  const plus = plusOf(ctx);
  if (anyPerm(env, 'lists', 'groupban', 'gameban', 'discordtools')) add('cases', 'Cases', null, plus.cases.items.filter((c) => has(c.target, c.action, c.reason, c.by, `#${c.n}`, c.n)).reverse().map((c) => ({ text: `#${c.n} ${c.action} · ${c.target}${c.reason ? ` · ${c.reason}` : ''}`, at: c.at, player: (/@?([A-Za-z0-9_]{3,20})/.exec(c.target) || [])[1] || null })));
  if (anyPerm(env, 'lists', 'gameban', 'groupban', 'discordtools')) add('appeals', 'Ban appeals', 'appeals', appealsOf(ctx).filter((a) => has(a.robloxName, a.discordName, a.reason, a.why, a.extra, a.note, `#${a.id}`)).reverse().map((a) => ({ text: `#${a.id} ${a.type} ban · ${a.robloxName ? `@${a.robloxName}` : a.discordName} · ${a.status}`, at: a.at })));
  if (anyPerm(env, 'lists', 'discordtools')) {
    add('bugs', 'Bug reports', 'bugs', plus.bugs.filter((b) => has(b.what, b.where, b.steps, b.robloxName, b.discordName, b.note, `#${b.id}`)).reverse().map((b) => ({ text: `#${b.id} ${b.what} · ${b.status}`, at: b.at })));
    const tickets = sctx.tickets && Array.isArray(sctx.tickets.items) ? sctx.tickets.items : [];
    add('tickets', 'Tickets', 'apps', tickets.filter((t) => has(t.details, t.discordTag, t.type, `#${t.id}`)).reverse().map((t) => ({ text: `#${t.id} ${t.type} · ${t.discordTag} · ${String(t.details || '').slice(0, 80)} · ${t.status}`, at: t.created })));
  }
  add('todos', 'Team to-do', 'todo', env.extras.todos.filter((t) => has(t.text, t.who, t.by)).map((t) => ({ text: `${t.done ? '✅ ' : ''}${t.text}${t.who ? ` · ${t.who}` : ''}`, at: t.at })));
  if (anyPerm(env, 'announce')) add('partners', 'Partners', 'partners', plus.partners.filter((p) => has(p.name, p.link, p.ad)).map((p) => ({ text: p.name, at: p.added })));
  // Team space (only the lists and items this account can see)
  try {
    const T = require('../team');
    const can = (a, p) => env.can(a, p);
    const hits = [];
    for (const [type, t] of Object.entries(T.TYPES)) {
      if (!T.rights(type, account, can).view) continue;
      for (const i of T.list(ctx, type, account, can).items) {
        if (!has(t.title, i.by, i.status, ...Object.values(i.data || {}))) continue;
        const d = i.data || {};
        const main = d.title || d.question || d.name || d.term || d.who || d.what || d.q || Object.values(d).find((v) => typeof v === 'string') || t.title;
        hits.push({ text: `${t.icon} ${t.title}: ${String(main).slice(0, 90)}${i.status ? ` · ${i.status}` : ''}`, at: i.at, teamType: type });
      }
    }
    add('teamspace', 'Team space', 'teamspace', hits.sort((a, b) => b.at - a.at));
  } catch {
    // Team space not set up
  }
  // Staff handbook
  try {
    const hb = require('../big/store').bs(ctx).d.handbook || [];
    add('handbook', 'Staff handbook', 'handbook', hb.filter((p) => has(p.title, p.body, p.text)).map((p) => ({ text: `📖 ${p.title}`, at: p.updated || p.at || null })));
  } catch {
    // no handbook
  }
  // Player records: history, strikes and the watchlist
  if (anyPerm(env, 'lists', 'strikes')) {
    const people = new Map();
    const scan = (store, label) => {
      const data = store && store.data && typeof store.data === 'object' ? store.data : {};
      for (const [id, list] of Object.entries(data)) {
        if (!Array.isArray(list) || !/^\d+$/.test(id)) continue;
        for (const e of list) {
          if (!e || !has(id, e.name, e.action, e.details, e.reason, e.moderatorTag, label)) continue;
          const key = `${label}|${id}|${e.at || ''}|${e.action || ''}`;
          if (!people.has(key)) people.set(key, { text: `${label === 'Strike' ? '⚠️ Strike' : `📋 ${e.action || label}`} · ${e.name ? `@${e.name}` : `ID ${id}`}${e.reason ? ` · ${String(e.reason).slice(0, 70)}` : ''}`, at: e.at || null, player: e.name || null });
        }
      }
    };
    scan(ctx.history, 'Record');
    scan(ctx.strikes, 'Strike');
    const watch = ctx.watchlist && ctx.watchlist.data ? Object.entries(ctx.watchlist.data) : [];
    for (const [id, w] of watch) if (w && has(id, w.name, w.reason, w.by)) people.set(`w|${id}`, { text: `👀 Watchlist · @${w.name || id}${w.reason ? ` · ${String(w.reason).slice(0, 70)}` : ''}`, at: w.at || null, player: w.name || null });
    add('records', 'Player records', null, [...people.values()].sort((a, b) => (b.at || 0) - (a.at || 0)));
  }
  // Staff accounts
  if (anyPerm(env, 'accounts') && env.users) {
    add('accounts', 'Staff accounts', 'staff', env.users.list().filter((a) => has(a.name, a.roblox && a.roblox.name, a.discordId, a.locked ? 'locked' : '', a.viewOnly ? 'view only' : '')).map((a) => ({ text: `👤 ${a.name}${a.owner ? ' (owner)' : ''}${a.locked ? ' · 🔒 locked' : ''}${a.roblox ? ` · Roblox @${a.roblox.name}` : ''}`, at: null })));
  }
  // Saved replies and my own notes
  try {
    const replies = env.extras.replies || [];
    add('replies', 'Saved replies', 'account', (Array.isArray(replies) ? replies : []).filter((r) => has(r.text)).map((r) => ({ text: `💬 ${String(r.text).slice(0, 100)}`, at: r.at || null })));
  } catch {
    // none
  }
  const myNotes = String((env.extras.notes || {})[account.name.toLowerCase()] || '');
  if (myNotes && has(myNotes)) {
    const lines = myNotes.split('\n').filter((l) => has(l));
    add('mynotes', 'My notes', 'account', (lines.length ? lines : [myNotes.slice(0, 100)]).map((l) => ({ text: `🗒️ ${l.slice(0, 110)}`, at: null })));
  }
  if (isOwner(env)) {
    const adminLog = require('../features/adminLog');
    add('adminlog', 'Admin log', 'adminlog', adminLog.filter(env.activity(), { q }).reverse().map((r) => ({ text: `${r.who}: ${r.what}${r.details ? ` · ${String(r.details).slice(0, 80)}` : ''}`, at: r.at, q })));
  }
  return reply(200, { groups });
}

const COMMENT_PERMS = { appeal: ['lists', 'gameban', 'groupban', 'discordtools'], bug: ['lists', 'discordtools'], ticket: ['lists', 'discordtools'] };

/** Staff-only comments on appeals, bug reports and tickets. Never sent to Discord. */
async function comments(env, body, POST, reply) {
  const q = env.url.searchParams;
  const kind = str(POST ? body.kind : q.get('kind'), 10);
  if (!Object.prototype.hasOwnProperty.call(COMMENT_PERMS, kind)) throw new UserError('Unknown kind.');
  need(env, ...COMMENT_PERMS[kind]);
  const ex = env.extras;
  if (!POST) {
    const ids = str(q.get('ids') || '', 2000).split(',').map((x) => x.trim()).filter((x) => /^[\w-]{1,20}$/.test(x)).slice(0, 200);
    const out = {};
    for (const id of ids) out[id] = ex.commentsOf(kind, id);
    return reply(200, { comments: out });
  }
  const id = str(String(body.id), 20);
  if (!/^[\w-]{1,20}$/.test(id)) throw new UserError('Unknown item.');
  if (str(body.op, 10) === 'remove') {
    ex.removeComment(kind, id, str(body.commentId, 20), env.account.name, isOwner(env));
    return reply(200, { ok: true, message: 'Comment removed.' });
  }
  const c = ex.addComment(kind, id, body.text, env.account.name);
  env.record(env.account.name, 'Staff comment', `${kind} #${id}: ${c.text.slice(0, 100)}`);
  return reply(200, { ok: true, message: 'Comment added.' });
}

/** When the team uses the dashboard: average number of people per weekday and hour (UK), last 8 weeks. */
async function onlineTimes(env, body, POST, reply) {
  if (!isOwner(env)) need(env, 'accounts', 'host', 'ranks');
  const who = str(env.url.searchParams.get('who') || '', 40).toLowerCase();
  const weeks = 8;
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0)); // Monday first
  const cut = new Date(Date.now() - weeks * 7 * DAY).toISOString().slice(0, 10);
  const names = [];
  for (const [name, days] of Object.entries(env.extras.usage)) {
    if (who && name !== who) continue;
    names.push(name);
    for (const [day, hours] of Object.entries(days)) {
      if (day < cut) continue;
      const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
      for (const h of hours) if (h >= 0 && h < 24) grid[dow][h] += 1;
    }
  }
  const avg = grid.map((row) => row.map((n) => Math.round((n / weeks) * 10) / 10));
  const people = env.users.list().map((a) => a.name);
  return reply(200, { grid: avg, weeks, people, tracked: names.length });
}

/** Has this account seen the welcome tour? (A first sign-in offers it.) */
async function tour(env, body, POST, reply) {
  if (POST) {
    env.extras.setPrefs(env.account.name, { tourDone: true });
    return reply(200, { ok: true });
  }
  const p = env.extras.prefsOf(env.account.name);
  const signedInBefore = env.signins.list({ who: env.account.name, kind: 'in', limit: 3 }).length > 1;
  return reply(200, { offer: !p.tourDone && !signedInBefore, done: p.tourDone });
}

// ------------------------------------------------------------ v50: a player's full timeline

/** Everything about one Roblox player, newest first: history, strikes, notes, Bot log, sessions hosted. */
function playerTimeline(ctx, userId, name) {
  const root = ctx.rootCtx || ctx;
  const id = String(userId);
  const lname = String(name || '').toLowerCase();
  const out = [];
  const seen = new Set();
  const push = (x) => {
    const key = `${Math.round(Number(x.at) / 5000)}|${x.text.slice(0, 40)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(x);
  };
  for (const h of ctx.history ? ctx.history.list(id) : []) {
    const note = h.action === 'Staff note';
    push({ at: h.at, kind: note ? 'note' : 'action', text: note ? `Note: ${h.reason || ''}` : `${h.action}${h.details ? ` · ${h.details}` : ''}${h.reason && h.reason !== 'No reason given' ? ` · ${h.reason}` : ''}`, by: h.moderatorTag || '' });
  }
  for (const s of ctx.strikes ? ctx.strikes.list(id) : []) push({ at: s.at, kind: 'strike', text: `Strike${s.reason ? `: ${s.reason}` : ''}`, by: s.moderatorTag || '' });
  if (root.botLog && Array.isArray(root.botLog.items)) {
    for (const b of root.botLog.items) {
      const t = `${b.target || ''} ${b.details || ''}`.toLowerCase();
      if (!(t.includes(`id ${id}`) || (lname && (t.includes(`@${lname}`) || t.split(/[^a-z0-9_]+/).includes(lname))))) continue;
      push({ at: b.at, kind: 'log', text: `${b.action}${b.reason ? ` · ${b.reason}` : ''}`, by: b.by || '', server: b.serverName || '' });
    }
  }
  const sessions = ctx.sessionLog && Array.isArray(ctx.sessionLog.items) ? ctx.sessionLog.items : [];
  for (const s of sessions) {
    const hosted = s.host && ((s.host.id && String(s.host.id) === id) || (lname && String(s.host.name || '').toLowerCase() === lname));
    if (hosted) push({ at: s.at || s.startsAt, kind: 'session', text: `Hosted a ${s.type || 'session'}${s.note ? ` · ${s.note}` : ''}`, by: '' });
  }
  // v50.1: no Discord formatting (**bold**, <@id>...) in the page's plain text
  const { plain } = require('../features/botLog');
  return out.filter((x) => Number.isFinite(Number(x.at))).sort((a, b) => b.at - a.at).slice(0, 200).map((x) => ({ ...x, text: plain(x.text, 400), by: plain(x.by || '', 80) }));
}

async function timeline(env, body, POST, reply) {
  if (!anyPerm(env, 'lists', 'strikes', 'ranks', 'groupban', 'gameban')) throw new UserError("Your dashboard account can't see player records. Ask an admin.");
  const id = String(env.url.searchParams.get('id') || '').replace(/\D/g, '').slice(0, 20);
  if (!id) throw new UserError('Look up a player first.');
  const name = String(env.url.searchParams.get('name') || '').slice(0, 40);
  return reply(200, { items: playerTimeline(env.ctx, id, name) });
}

module.exports = {
  '/api/playertimeline': timeline,
  playerTimeline,
  '/api/searchall': searchAll,
  '/api/comments': comments,
  '/api/onlinetimes': onlineTimes,
  '/api/tour': tour,
  '/api/signins': signins,
  '/api/team': team,
  '/api/me': me,
  '/api/mynotes': mynotes,
  '/api/myactivity': myactivity,
  '/api/system': system,
  '/api/links': links,
  '/api/prefs': prefs,
  '/api/todos': todos,
  '/api/replies': replies,
  '/api/notice': notice,
  '/api/bell': bell,
  '/api/calendar': calendar,
  '/api/trends': trends,
  '/api/playerextra': playerExtra,
  '/api/help': help,
};
