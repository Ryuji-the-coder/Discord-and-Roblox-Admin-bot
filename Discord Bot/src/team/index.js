'use strict';

/** v43: Team space lists (engine), analytics and toolbox helpers. */

const crypto = require('node:crypto');
const path = require('node:path');
const { UserError } = require('../errors');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { TYPES } = require('./types');

const DAY = 86_400_000;
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');

class TeamStore {
  constructor(file = path.join(DATA_DIR, 'team.json')) {
    this.file = file;
    const saved = readJson(file, {}) || {};
    this.items = Array.isArray(saved.items) ? saved.items : [];
    this.growth = Array.isArray(saved.growth) ? saved.growth : [];
  }
  save() {
    writeJson(this.file, { items: this.items, growth: this.growth });
  }
}

function ts(ctx) {
  const root = ctx.rootCtx || ctx;
  if (!root.teamStore) root.teamStore = new TeamStore(root.teamStorePath || path.join(DATA_DIR, 'team.json'));
  return root.teamStore;
}

/** 'all', 'owner', or permission names split by spaces (any of them). */
function allowed(rule, account, can) {
  if (!rule || rule === 'all') return Boolean(account);
  if (!account) return false;
  if (account.owner) return true;
  return String(rule).split(/\s+/).some((p) => p !== 'owner' && can(account, p));
}

function rights(type, account, can) {
  const t = TYPES[type];
  const view = allowed(t.view || 'all', account, can);
  return { view, add: view && allowed(t.add, account, can), manage: view && allowed(t.manage, account, can) };
}

function cleanData(type, input) {
  const t = TYPES[type];
  const out = {};
  for (const [key, label, kind, opt, required] of t.fields) {
    const v = input ? input[key] : undefined;
    let val;
    if (kind === 'text') val = str(v, opt || 200);
    else if (kind === 'long') val = typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, opt || 2000) : '';
    else if (kind === 'url') {
      val = str(v, 500);
      if (val && !/^https?:\/\/\S+$/i.test(val)) throw new UserError(`${label}: use a full link starting with https://`);
    } else if (kind === 'bool') val = v === true;
    else if (kind === 'select') {
      val = opt.includes(v) ? v : opt[0];
    } else if (kind === 'multi') {
      val = (Array.isArray(v) ? v : []).filter((x) => opt.includes(x));
      val = opt.filter((x) => val.includes(x));
    } else if (kind === 'number') {
      if (v === '' || v === null || v === undefined) val = null;
      else {
        val = Number(v);
        if (!Number.isFinite(val) || val < opt[0] || val > opt[1]) throw new UserError(`${label}: pick a number from ${opt[0]} to ${opt[1].toLocaleString('en-GB')}.`);
        val = Math.round(val * 100) / 100;
      }
    } else if (kind === 'date') {
      val = str(v, 10);
      if (val && !/^\d{4}-\d{2}-\d{2}$/.test(val)) throw new UserError(`${label}: pick a date.`);
    } else if (kind === 'datetime') {
      if (v === '' || v === null || v === undefined) val = null;
      else {
        val = typeof v === 'number' ? v : Date.parse(String(v));
        if (!Number.isFinite(val)) throw new UserError(`${label}: pick a date and time.`);
      }
    } else if (kind === 'lines') {
      val = String(v || '').replace(/\r/g, '').split('\n').map((l) => l.trim().slice(0, 200)).filter(Boolean).slice(0, opt || 20);
    }
    const empty = val === '' || val === null || val === undefined || (Array.isArray(val) && !val.length);
    if (required && empty) throw new UserError(`Fill in "${label}".`);
    out[key] = val;
  }
  if (type === 'poll' && (out.options.length < 2 || out.options.length > 8)) throw new UserError('A poll needs 2 to 8 options.');
  return out;
}

function visibleItems(ctx, type, account, can) {
  const t = TYPES[type];
  const r = rights(type, account, can);
  if (!r.view) return [];
  const me = account.name.toLowerCase();
  return ts(ctx).items.filter((i) => i.type === type && (!t.private || r.manage || i.by.toLowerCase() === me));
}

function view(item, account, t, r) {
  const me = account.name.toLowerCase();
  const out = { id: item.id, by: item.by, at: item.at, updated: item.updated || null, data: item.data, status: item.status || null, mine: item.by.toLowerCase() === me, canEdit: r.manage || item.by.toLowerCase() === me };
  if (t.votes === 'choice') {
    const counts = item.data.options.map(() => 0);
    for (const c of Object.values(item.votes || {})) if (counts[c] !== undefined) counts[c] += 1;
    out.counts = counts;
    out.myVote = item.votes && item.votes[me] !== undefined ? item.votes[me] : null;
    out.closed = Boolean(item.data.closes && item.data.closes < Date.now());
  }
  if (t.votes === 'up') {
    out.ups = Object.keys(item.votes || {}).length;
    out.myVote = Boolean(item.votes && item.votes[me]);
  }
  if (t.reads) {
    out.readBy = r.manage || out.mine ? (item.reads || []) : undefined;
    out.readCount = (item.reads || []).length;
    out.read = (item.reads || []).map((x) => x.toLowerCase()).includes(me);
  }
  return out;
}

function list(ctx, type, account, can) {
  const t = TYPES[type];
  if (!t) throw new UserError('Unknown list.');
  const r = rights(type, account, can);
  if (!r.view) throw new UserError("Your dashboard account can't see this list.");
  const items = visibleItems(ctx, type, account, can).map((i) => view(i, account, t, r));
  items.sort((a, b) => (Boolean(b.data.pinned) - Boolean(a.data.pinned)) || b.at - a.at);
  const out = { type, items: items.slice(0, 500), rights: r };
  if (t.money) {
    let inn = 0;
    let outt = 0;
    for (const i of items) (i.data.kind === 'Out' ? (outt += i.data.amount || 0) : (inn += i.data.amount || 0));
    out.totals = { in: inn, out: outt, balance: inn - outt };
  }
  return out;
}

function change(ctx, body, account, can) {
  const type = str(body.type, 20);
  const t = TYPES[type];
  if (!t) throw new UserError('Unknown list.');
  const r = rights(type, account, can);
  if (!r.view) throw new UserError("Your dashboard account can't see this list.");
  const store = ts(ctx);
  const op = str(body.op, 10);
  const me = account.name.toLowerCase();
  const item = body.id ? store.items.find((i) => i.id === str(body.id, 20) && i.type === type) : null;
  if (body.id && !item) throw new UserError('That one has gone. Refresh the page.');
  if (item && t.private && !r.manage && item.by.toLowerCase() !== me) throw new UserError('Not allowed.');
  let message = 'Saved.';
  if (op === 'add') {
    if (!r.add) throw new UserError("Your dashboard account can't add to this list.");
    const data = cleanData(type, body.data);
    if (t.onePer) {
      const mine = store.items.find((i) => i.type === type && i.by.toLowerCase() === me);
      if (mine) {
        mine.data = data;
        mine.updated = Date.now();
        store.save();
        return { ok: true, message: 'Updated yours.' };
      }
    }
    if (store.items.filter((i) => i.type === type).length >= 2000) throw new UserError('This list is full. Remove some old ones first.');
    store.items.push({ id: crypto.randomBytes(5).toString('hex'), type, by: account.name, at: Date.now(), data, status: t.statuses ? t.statuses[0] : null, votes: {}, reads: [] });
    message = `Added to ${t.title}.`;
  } else if (op === 'edit') {
    if (!item) throw new UserError('Pick one to change.');
    if (!r.manage && item.by.toLowerCase() !== me) throw new UserError('Only the person who added it, or an admin, can change it.');
    item.data = cleanData(type, body.data);
    item.updated = Date.now();
  } else if (op === 'remove') {
    if (!item) throw new UserError('Pick one to remove.');
    if (!r.manage && item.by.toLowerCase() !== me) throw new UserError('Only the person who added it, or an admin, can remove it.');
    store.items = store.items.filter((i) => i !== item);
    message = 'Removed.';
  } else if (op === 'status') {
    if (!item || !t.statuses) throw new UserError('No status to change.');
    if (!r.manage) throw new UserError('Only admins can change the status.');
    if (!t.statuses.includes(body.status)) throw new UserError('Pick a status.');
    item.status = body.status;
    item.updated = Date.now();
    message = `Marked as ${body.status}.`;
  } else if (op === 'vote') {
    if (!item || !t.votes) throw new UserError('Nothing to vote on.');
    item.votes = item.votes || {};
    if (t.votes === 'choice') {
      if (item.data.closes && item.data.closes < Date.now()) throw new UserError('This poll has closed.');
      const c = Number(body.choice);
      if (!Number.isInteger(c) || c < 0 || c >= item.data.options.length) throw new UserError('Pick an option.');
      item.votes[me] = c;
      message = 'Vote saved.';
    } else {
      if (item.votes[me]) delete item.votes[me];
      else item.votes[me] = true;
      message = item.votes[me] ? 'Voted.' : 'Vote taken back.';
    }
  } else if (op === 'read') {
    if (!item || !t.reads) return { ok: true };
    item.reads = item.reads || [];
    if (!item.reads.map((x) => x.toLowerCase()).includes(me)) item.reads.push(account.name);
    message = '';
  } else throw new UserError('Unknown request.');
  store.save();
  return { ok: true, message };
}

/** For the home page: unread notices, open items waiting for me, upcoming countdowns. */
function summary(ctx, account, can) {
  const out = { unread: 0, waiting: 0, next: null };
  const me = account.name.toLowerCase();
  for (const i of ts(ctx).items) {
    if (i.type === 'notice' && rights('notice', account, can).view && !(i.reads || []).map((x) => x.toLowerCase()).includes(me)) out.unread += 1;
    if (['incident', 'request', 'dashbug'].includes(i.type) && rights(i.type, account, can).manage && TYPES[i.type].statuses && i.status === TYPES[i.type].statuses[0]) out.waiting += 1;
    if (i.type === 'countdown' && i.data.when > Date.now() && (!out.next || i.data.when < out.next.when)) out.next = { title: i.data.title, when: i.data.when };
  }
  return out;
}

// ------------------------------------------------------------------ analytics

function dayKey(t) {
  return new Date(t).toISOString().slice(0, 10);
}

function analytics({ activity = [], signins = [], growth = [], days = 30, now = Date.now() } = {}) {
  const from = now - days * DAY;
  const recent = activity.filter((a) => a.at >= from);
  const byDay = {};
  for (let i = days - 1; i >= 0; i -= 1) byDay[dayKey(now - i * DAY)] = 0;
  const kinds = {};
  const people = {};
  const reasons = {};
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const a of recent) {
    const k = dayKey(a.at);
    if (k in byDay) byDay[k] += 1;
    kinds[a.what] = (kinds[a.what] || 0) + 1;
    if (a.who) people[a.who] = (people[a.who] || 0) + 1;
    const m = /(?:reason|because)[:\s]+([^·(]{3,60})/i.exec(a.details || '');
    if (m) { const r = m[1].trim().toLowerCase(); reasons[r] = (reasons[r] || 0) + 1; }
    const d = new Date(new Date(a.at).toLocaleString('en-US', { timeZone: 'Europe/London' }));
    heat[(d.getDay() + 6) % 7][d.getHours()] += 1;
  }
  const top = (o, n = 10) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, n).map(([name, count]) => ({ name, count }));
  const logins = {};
  for (const k of Object.keys(byDay)) logins[k] = 0;
  for (const s of signins) if (s.at >= from && s.kind === 'in' && dayKey(s.at) in logins) logins[dayKey(s.at)] += 1;
  const failed = signins.filter((s) => s.at >= from && s.kind === 'failed').length;
  return {
    days,
    total: recent.length,
    perDay: Object.entries(byDay).map(([day, count]) => ({ day, count })),
    kinds: top(kinds, 12),
    people: top(people, 12),
    reasons: top(reasons, 8),
    heat,
    logins: Object.entries(logins).map(([day, count]) => ({ day, count })),
    failedLogins: failed,
    growth: growth.filter((g) => Date.parse(g.day) >= from - DAY),
  };
}

/** Once a day: group and Discord member counts (for the growth chart). */
async function sampleGrowth(ctx, client, now = Date.now()) {
  const store = ts(ctx);
  const day = dayKey(now);
  if (store.growth.some((g) => g.day === day)) return null;
  const g = await (ctx.roblox && ctx.roblox.getGroupInfo ? ctx.roblox.getGroupInfo().catch(() => null) : null);
  const guild = client && client.guilds ? client.guilds.cache.get(String(ctx.config.serverId)) : null;
  const entry = { day, group: g ? Number(g.memberCount) || null : null, discord: guild ? guild.memberCount || null : null };
  if (entry.group === null && entry.discord === null) return null;
  store.growth.push(entry);
  store.growth = store.growth.slice(-400);
  store.save();
  return entry;
}

module.exports = { TYPES, TeamStore, ts, rights, cleanData, list, change, summary, analytics, sampleGrowth };
