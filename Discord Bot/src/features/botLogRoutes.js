'use strict';

/** v46: the dashboard's Bot log page (everything the bot logged, from every server). */

const { UserError } = require('../errors');
const B = require('./botLog');

const str = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function canSee(env) {
  return env.can(env.account, 'lists') || env.can(env.account, 'accounts');
}

async function botlog(env, body, POST, reply) {
  if (!canSee(env)) throw new UserError("Your dashboard account can't see the bot log. Ask an admin for the \"See lists\" permission.");
  if (POST) throw new UserError('This page only shows the log.');
  const root = env.ctx.rootCtx || env.ctx;
  const store = root.botLog || (root.botLog = new B.BotLogStore());
  const sp = env.url.searchParams;
  const p = { server: str(sp.get('server'), 25), kind: str(sp.get('kind'), 20), who: str(sp.get('who'), 60), q: str(sp.get('q'), 80), from: str(sp.get('from'), 10), to: str(sp.get('to'), 10), before: sp.get('before'), after: sp.get('after'), limit: sp.get('limit') };
  if (sp.get('csv') === '1') {
    const rows = store.list({ ...p, before: null, after: null, limit: 500 }).items;
    const all = [];
    let before = null;
    for (let i = 0; i < 40; i += 1) {
      const r = store.list({ ...p, before, after: null, limit: 500 });
      all.push(...r.items);
      if (!r.more || !r.items.length) break;
      before = r.items[r.items.length - 1].id;
    }
    const cell = (v) => {
      let t = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
      if (/^[=+\-@]/.test(t)) t = `'${t}`; // never a spreadsheet formula
      return `"${t.replace(/"/g, '""')}"`;
    };
    const lines = [['When (UTC)', 'Server', 'Kind', 'What', 'Who it was about', 'Done by', 'Reason', 'Details', 'Case'].map(cell).join(',')];
    for (const x of (all.length ? all : rows)) lines.push([new Date(x.at).toISOString().replace('T', ' ').slice(0, 16), x.serverName, B.KINDS[x.kind] || x.kind, x.action, x.target, x.by, x.reason, x.details, x.case ? `#${x.case}` : ''].map(cell).join(','));
    return reply(200, `﻿${lines.join('\r\n')}\r\n`, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="bot-log.csv"' });
  }
  const r = store.list(p);
  // v50: the Undo button for rank changes, bans and strikes (7 days)
  if (root.undo && typeof root.undo.forLogEntry === 'function') {
    const U = require('./undo');
    for (const x of r.items) {
      const u = root.undo.forLogEntry(x);
      if (u && env.can(env.account, U.UNDO_PERM[u.kind])) x.undo = { id: u.id, label: u.label };
    }
  }
  const servers = require('../servers').ourServerIds(root).map((id) => {
    const g = env.client && env.client.guilds && env.client.guilds.cache ? env.client.guilds.cache.get(id) : null;
    return { id, name: g ? g.name : (root.servers && root.servers.get(id).name) || id, main: id === String(root.config.serverId) };
  });
  return reply(200, { ...r, kinds: B.KINDS, servers, latest: store.seq });
}

module.exports = { '/api/botlog': botlog };
