'use strict';

/** v43 routes: Team space, analytics, toolbox. Registered in features/routes.js. */

const { UserError } = require('../errors');
const T = require('./index');

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function types(env, body, POST, reply) {
  const out = {};
  for (const [k, t] of Object.entries(T.TYPES)) {
    const r = T.rights(k, env.account, env.can);
    if (r.view) out[k] = { group: t.group, icon: t.icon, title: t.title, about: t.about, fields: t.fields, statuses: t.statuses || null, votes: t.votes || null, reads: Boolean(t.reads), private: Boolean(t.private), money: Boolean(t.money), onePer: Boolean(t.onePer), rights: r };
  }
  return reply(200, { types: out });
}

async function list(env, body, POST, reply) {
  return reply(200, T.list(env.ctx, str(env.url.searchParams.get('type'), 20), env.account, env.can));
}

async function change(env, body, POST, reply) {
  if (!POST) throw new UserError('Use the form.');
  const r = T.change(env.ctx, body, env.account, env.can);
  if (body.op && body.op !== 'read' && body.op !== 'vote') env.record(env.account.name, `Team space: ${body.op}`, `${(T.TYPES[body.type] || {}).title || body.type}`);
  return reply(200, r);
}

async function summary(env, body, POST, reply) {
  return reply(200, T.summary(env.ctx, env.account, env.can));
}

async function analytics(env, body, POST, reply) {
  if (!env.can(env.account, 'accounts') && !env.account.owner) throw new UserError('Only admins can see the analytics.');
  const days = Math.min(90, Math.max(7, Number(env.url.searchParams.get('days')) || 30));
  const signins = env.signins && env.signins.items ? env.signins.items : [];
  return reply(200, T.analytics({ activity: env.activity(), signins, growth: T.ts(env.ctx).growth, days }));
}

async function qr(env, body, POST, reply) {
  const text = String(env.url.searchParams.get('text') || '').slice(0, 800);
  if (!text) throw new UserError('Type something first.');
  const png = await require('qrcode').toBuffer(text, { width: 320, margin: 2 });
  return reply(200, png, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
}

async function robloxUser(env, body, POST, reply) {
  const q = str(env.url.searchParams.get('q'), 40);
  if (!q) throw new UserError('Type a username or ID.');
  const u = await require('../robloxActions').findUser(env.ctx, q);
  return reply(200, { id: u.id, name: u.name, displayName: u.displayName || u.name });
}

module.exports = {
  '/api/team/types': types,
  '/api/team/list': list,
  '/api/team/change': change,
  '/api/team/summary': summary,
  '/api/analytics': analytics,
  '/api/tools/qr': qr,
  '/api/tools/user': robloxUser,
};

// The person's own CSS from Customise (served as a file so the page's security rules allow it)
module.exports['/api/mycss'] = async (env, body, POST, reply) => {
  const p = env.extras && env.extras.prefsOf ? env.extras.prefsOf(env.account.name) : null;
  const css = p && p.look && typeof p.look.css === 'string' ? p.look.css : '';
  return reply(200, css, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
};
