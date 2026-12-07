'use strict';

/** "Export everything" (owner only): one .zip of spreadsheets. Never includes settings.txt, passwords, sessions or keys. */

const { makeZip, toCsv } = require('./zip');

const iso = (ms) => (ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 19) : '');

function listRows(store, header, map) {
  const rows = [header];
  for (const [key, items] of Object.entries((store && store.data) || {})) for (const x of Array.isArray(items) ? items : []) rows.push(map(key, x));
  return rows;
}

function buildExport(ctx, { activity = [], adminLogCsv = null, historyCsv = null, extras = null, signins = null } = {}) {
  const files = [];
  const add = (name, rows) => files.push({ name, data: toCsv(rows) });
  if (historyCsv) files.push({ name: 'moderation-history.csv', data: historyCsv });
  else add('moderation-history.csv', listRows(ctx.history, ['Roblox ID', 'Name', 'When (UTC)', 'Action', 'Details', 'Reason', 'By'], (k, x) => [k, x.name, iso(x.at), x.action, x.details, x.reason, x.moderatorTag]));
  add('strikes.csv', listRows(ctx.strikes, ['Roblox ID', 'Name', 'When (UTC)', 'Reason', 'By'], (k, x) => [k, x.name, iso(x.at), x.reason, x.moderatorTag]));
  add('discord-warnings.csv', listRows(ctx.warnings, ['Discord ID', 'When (UTC)', 'Reason', 'By'], (k, x) => [k, iso(x.at), x.reason, x.moderatorTag]));
  add('linked-accounts.csv', [['Discord ID', 'Roblox ID', 'Roblox name'], ...Object.entries((ctx.links && ctx.links.data) || {}).map(([d, l]) => [d, l.robloxId, l.name])]);
  add('temporary-bans.csv', [['Roblox ID', 'Name', 'Until (UTC)', 'Reason', 'By'], ...Object.entries((ctx.tempBans && ctx.tempBans.data) || {}).map(([id, b]) => [id, b.name, iso(b.until), b.reason, b.moderatorTag])]);
  const plus = require('../plus/store').ps(ctx);
  add('cases.csv', [['Case', 'When (UTC)', 'Action', 'Who', 'By', 'Reason', 'Details'], ...plus.cases.items.map((c) => [c.n, iso(c.at), c.action, c.target, c.by, c.reason, c.details])]);
  add('bug-reports.csv', [['Bug', 'When (UTC)', 'Discord', 'Roblox', 'What', 'Where', 'Status', 'By', 'Note'], ...plus.bugs.map((b) => [b.id, iso(b.at), b.discordName, b.robloxName, b.what, b.where, b.status, b.decidedBy, b.note])]);
  add('partners.csv', [['Name', 'Link', 'Ad every (days)', 'Renew by', 'Contact (Discord ID)'], ...plus.partners.map((p) => [p.name, p.link, p.everyDays, iso(p.renew), p.contact])]);
  const appeals = require('../more/store').ms(ctx).appeals || [];
  add('ban-appeals.csv', [['Appeal', 'When (UTC)', 'Type', 'Discord', 'Roblox', 'Banned for', 'Why unban', 'Status', 'Decided by', 'Message'], ...appeals.map((a) => [a.id, iso(a.at), a.type, a.discordName, a.robloxName, a.reason, a.why, a.status, a.decidedBy, a.note])]);
  if (ctx.tickets && Array.isArray(ctx.tickets.items)) add('tickets.csv', [['Ticket', 'Opened (UTC)', 'Type', 'Discord', 'Details', 'Status', 'Closed by', 'Closed (UTC)'], ...ctx.tickets.items.map((t) => [t.id, iso(t.created), t.type, t.discordTag, t.details, t.status, t.closedBy, iso(t.closedAt)])]);
  if (ctx.loa && Array.isArray(ctx.loa.items)) add('leave.csv', [['Name', 'Roblox ID', 'From', 'To', 'Reason', 'Status'], ...ctx.loa.items.map((l) => [l.name, l.robloxId, iso(l.start).slice(0, 10), iso(l.end).slice(0, 10), l.reason, l.status])]);
  if (extras) add('team-to-do.csv', [['Task', 'Who', 'Due', 'Done', 'Added by'], ...extras.todos.map((t) => [t.text, t.who, iso(t.due), t.done ? 'yes' : 'no', t.by])]);
  if (signins) add('sign-ins.csv', [['When (UTC)', 'Account', 'What', 'Device', 'New device', 'Two-step', 'Details'], ...signins.items.map((x) => [iso(x.at), x.who, x.kind, x.device, x.newDevice ? 'yes' : '', x.twoStep ? 'yes' : '', x.note])]);
  if (adminLogCsv) files.push({ name: 'admin-log.csv', data: adminLogCsv });
  files.push({ name: 'README.txt', data: `Dungeons Cafe export, ${new Date().toUTCString()}\r\n\r\nEach file opens in Excel, Numbers or Google Sheets. Times are UTC.\r\nThis export never includes settings.txt, passwords, login sessions, the Roblox cookie or API keys.\r\n` });
  return makeZip(files);
}

module.exports = { buildExport };
