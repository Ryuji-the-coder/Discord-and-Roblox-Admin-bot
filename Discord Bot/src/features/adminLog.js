'use strict';

/** The owner-only Admin log: everything every dashboard account has done, with filters, totals and a CSV download. */

const DAY = 86_400_000;
const KEEP_DAYS = 180;
const KEEP_MAX = 20_000;

const KINDS = {
  security: 'Logins and security',
  accounts: 'Staff accounts',
  settings: 'Settings and add-ons',
  actions: 'Actions (players, ranks, Discord, game)',
};

/** Which group an entry belongs to, from what was done. */
function kindOf(what) {
  const w = String(what).toLowerCase();
  if (/log(ged)? ?in|logged out|password|two-step|backup code|device|roblox account|too many/.test(w)) return 'security';
  if (/staff accounts|changed access|invited|set up account|account removed|account added|account switched off/.test(w)) return 'accounts';
  if (/add-on|server settings|server switched|rules|saved replies|questions|quiet hours|settings/.test(w)) return 'settings';
  return 'actions';
}

/** Keeps 180 days, and never more than 20,000 entries. */
function trim(list, now = Date.now()) {
  const from = now - KEEP_DAYS * DAY;
  let out = list.filter((a) => a.at >= from);
  if (out.length > KEEP_MAX) out = out.slice(-KEEP_MAX);
  return out;
}

/** Filters: who, kind, q (text), from/to (YYYY-MM-DD, UK days), failed (only failed), before (for "Show more"). */
function filter(list, p = {}) {
  const who = String(p.who || '').toLowerCase();
  const kind = KINDS[p.kind] ? p.kind : '';
  const q = String(p.q || '').toLowerCase().trim();
  const day = (s, end) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? Date.parse(`${s}T00:00:00Z`) + (end ? DAY : 0) : null);
  const from = day(p.from, false);
  const to = day(p.to, true);
  const before = Number(p.before) || Infinity;
  const what = String(p.what || '').toLowerCase();
  const hhmm = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : '');
  const tFrom = hhmm(p.tfrom);
  const tTo = hhmm(p.tto);
  const inTime = (at) => {
    if (!tFrom && !tTo) return true;
    const t = ukTime(at);
    const lo = tFrom || '00:00';
    const hi = tTo || '23:59';
    return lo <= hi ? t >= lo && t <= hi : t >= lo || t <= hi; // 22:00 to 02:00 goes past midnight
  };
  return list.filter((a) =>
    (!what || a.what.toLowerCase() === what)
    && inTime(a.at)
    &&
    (!who || a.who.toLowerCase() === who)
    && (!kind || (a.kind || kindOf(a.what)) === kind)
    && (!p.failed || !a.ok)
    && (from === null || a.at >= from)
    && (to === null || a.at < to)
    && a.at < before
    && (!q || `${a.who} ${a.what} ${a.details} ${a.server || ''} ${a.content || ''}`.toLowerCase().includes(q)));
}

const ukFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "18:05" in UK time. */
const ukTime = (at) => ukFormat.format(new Date(at));

/** Every different thing that's been done, most common first (for the "What was done" list). */
function actions(list) {
  const counts = new Map();
  for (const a of list) {
    const k = a.what;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([what, count]) => ({ what, count, kind: kindOf(what) }));
}

/** One line per account: last seen, actions and failures in the last 7 days. */
function summary(list, accounts, now = Date.now()) {
  const week = now - 7 * DAY;
  const by = new Map(accounts.map((a) => [a.name.toLowerCase(), { name: a.name, enabled: a.enabled !== false, owner: Boolean(a.owner), lastSeen: null, week: 0, failed: 0, total: 0 }]));
  for (const a of list) {
    const k = a.who.toLowerCase();
    if (!k) continue;
    if (!by.has(k)) by.set(k, { name: a.who, enabled: false, removed: true, lastSeen: null, week: 0, failed: 0, total: 0 });
    const s = by.get(k);
    s.total += 1;
    if (!s.lastSeen || a.at > s.lastSeen) s.lastSeen = a.at;
    if (a.at >= week) {
      if (a.ok) s.week += 1;
      else s.failed += 1;
    }
  }
  return [...by.values()].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
}

const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops spreadsheet formulas
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function csv(rows) {
  const lines = [['When (UK)', 'Account', 'Type', 'What', 'Details', 'What was sent', 'Server', 'Worked'].join(',')];
  for (const a of rows) {
    const when = new Date(a.at).toLocaleString('en-GB', { timeZone: 'Europe/London' });
    lines.push([when, a.who, KINDS[a.kind || kindOf(a.what)], a.what, a.details, (a.content || '').replace(/\*\*/g, ''), a.server || '', a.ok ? 'yes' : 'no'].map(cell).join(','));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

module.exports = { KINDS, kindOf, trim, filter, summary, csv, actions, ukTime, KEEP_DAYS };
