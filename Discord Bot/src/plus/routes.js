'use strict';

/** Dashboard routes for the v35 features. Each is registered in features/routes.js. */

const { UserError } = require('../errors');
const { ps } = require('./store');

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const need = (env, ...perms) => {
  if (!perms.some((p) => env.can(env.account, p))) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
};

// ------------------------------------------------------------ two-person approval

/** v50.1: someone who asked with a Discord command gets a DM when it's approved or turned down. */
const whoDecided = (account) => (account.roblox ? account.roblox.name : account.name);
const askedText = (item) => String(item.summary || '').replace(/ \(asked in Discord\)$/, '');
function tellAsker(env, item, text) {
  if (!item.askerDiscordId || !env.client) return;
  const { dm, EmbedBuilder, COLORS } = require('../staffplus/common');
  const e = new EmbedBuilder().setColor(text.startsWith('✅') ? COLORS.ok : COLORS.warn).setDescription(text.slice(0, 4000));
  dm(env.client, item.askerDiscordId, { embeds: [e] }).catch(() => {});
}

async function approvals(env, body, POST, reply) {
  const { ctx, account, client, record, runAction } = env;
  const store = ps(ctx);
  if (!POST) {
    const mine = (a) => env.can(account, a.perm) || a.by.toLowerCase() === account.name.toLowerCase();
    const row = (a) => ({ id: a.id, at: a.at, by: a.by, summary: a.summary, status: a.status, decidedBy: a.decidedBy || null, decidedAt: a.decidedAt || null, result: a.result || '', canDecide: a.status === 'waiting' && env.can(account, a.perm) && a.by.toLowerCase() !== account.name.toLowerCase(), canCancel: a.status === 'waiting' && a.by.toLowerCase() === account.name.toLowerCase() });
    const list = store.approvals.filter(mine).slice().reverse();
    return reply(200, { on: ctx.addons.enabled('twoperson'), waiting: list.filter((a) => a.status === 'waiting').map(row), recent: list.filter((a) => a.status !== 'waiting').slice(0, 30).map(row) });
  }
  const item = store.approvals.find((a) => a.id === str(body.id, 20));
  if (!item || item.status !== 'waiting') throw new UserError('That request was already decided, cancelled or ran out.');
  const op = str(body.op, 20);
  if (op === 'cancel') {
    if (item.by.toLowerCase() !== account.name.toLowerCase()) throw new UserError('Only the person who asked can cancel it.');
    Object.assign(item, { status: 'cancelled', decidedBy: account.name, decidedAt: Date.now() });
    store.save();
    record(account.name, 'Cancelled approval request', item.summary);
    return reply(200, { ok: true, message: 'Cancelled.' });
  }
  if (item.by.toLowerCase() === account.name.toLowerCase()) throw new UserError('Someone else has to approve your own request.');
  need(env, item.perm);
  if (op === 'deny') {
    Object.assign(item, { status: 'denied', decidedBy: account.name, decidedAt: Date.now() });
    store.save();
    record(account.name, 'Denied approval request', `${item.by}: ${item.summary}`);
    tellAsker(env, item, `❌ **${whoDecided(account)}** said no to your request: ${askedText(item)}.`);
    return reply(200, { ok: true, message: `Denied. ${item.by}'s request won't happen.` });
  }
  if (op !== 'approve') throw new UserError('Unknown change.');
  // v50.1: requests run out after 24 hours, even if the hourly tidy-up hasn't marked it yet
  if (Date.now() - item.at > 24 * 3600_000) {
    item.status = 'expired';
    store.save();
    throw new UserError('That request ran out (requests last 24 hours). Ask them to do it again.');
  }
  item.status = 'running';
  store.save();
  try {
    const message = await runAction(ctx, client, { ...item.body, approvedBy: account.name }, { ...account, name: `${item.by}, approved by ${account.name}` });
    Object.assign(item, { status: 'approved', decidedBy: account.name, decidedAt: Date.now(), result: String(message).slice(0, 300) });
    store.save();
    record(account.name, 'Approved request', `${item.by}: ${item.summary} → ${message}`);
    tellAsker(env, item, `✅ **${whoDecided(account)}** approved your request: ${askedText(item)}.\n${String(message).slice(0, 300)}`);
    return reply(200, { ok: true, message: `Approved and done. ${message}` });
  } catch (err) {
    item.status = 'waiting'; // can be tried again
    store.save();
    throw err;
  }
}

// ------------------------------------------------------------ bug reports

async function bugs(env, body, POST, reply) {
  const { ctx, account, client, record } = env;
  need(env, 'lists', 'discordtools');
  const store = ps(ctx);
  if (!POST) {
    const list = store.bugs.slice().reverse();
    return reply(200, { on: ctx.addons.enabled('bugs'), open: list.filter((b) => b.status === 'open'), done: list.filter((b) => b.status !== 'open').slice(0, 40) });
  }
  const status = str(body.status, 10);
  const r = await require('./support').decideBug(ctx, client, Number(body.id), status, { by: account.name, note: str(body.note, 900) });
  record(account.name, 'Bug report updated', `#${r.bug.id} → ${status}${r.bug.note ? ` · “${r.bug.note}”` : ''}`);
  return reply(200, { ok: true, message: `Bug #${r.bug.id} marked ${status}.${r.told ? ' The reporter was sent a DM.' : ''}` });
}

// ------------------------------------------------------------ partners

async function partners(env, body, POST, reply) {
  const { ctx, account, client, record } = env;
  need(env, 'announce');
  const community = require('./community');
  const store = ps(ctx);
  if (!POST) return reply(200, { on: ctx.addons.enabled('partners'), partners: store.partners.slice().sort((a, b) => a.name.localeCompare(b.name)) });
  const op = str(body.op, 20);
  if (op === 'save') {
    const p = community.savePartner(ctx, { id: str(body.id, 20), name: str(body.name, 60), link: str(body.link, 200), ad: str(body.ad, 1500), contact: str(body.contact, 25), renew: str(body.renew, 30), everyDays: body.everyDays }, account.name);
    record(account.name, 'Partner saved', p.name);
    return reply(200, { ok: true, message: `Saved ${p.name}.` });
  }
  if (op === 'remove') {
    const p = community.removePartner(ctx, str(body.id, 20));
    record(account.name, 'Partner removed', p.name);
    return reply(200, { ok: true, message: `Removed ${p.name}.` });
  }
  if (op === 'post') {
    const p = store.partners.find((x) => x.id === str(body.id, 20));
    if (!p) throw new UserError('That partner was removed.');
    const s = ctx.addons.settings('partners');
    if (!s.channelId) throw new UserError('Pick a channel for partner ads in the Partnerships add-on first.');
    const C = require('../staffplus/common');
    const msg = await C.post(client, s.channelId, community.partnerAd(p));
    if (!msg) throw new UserError("Couldn't post in the partner channel. Check the bot can send messages there.");
    p.lastPosted = Date.now();
    store.save();
    record(account.name, 'Partner ad posted', p.name);
    return reply(200, { ok: true, message: `Posted ${p.name}'s ad.` });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ game: specials, restarts, staff-only

async function cafeGame(env, body, POST, reply) {
  const { ctx, account, client, record } = env;
  const store = ps(ctx);
  const { SHUTDOWN_PRESETS, COUNTDOWNS } = require('../shutdownPresets');
  if (!POST) {
    return reply(200, {
      specials: { on: ctx.addons.enabled('specials'), canEdit: env.can(account, 'announce'), ...store.specials },
      lockBookings: (store.locks || []).filter((r) => !r.done).sort((a, b) => a.at - b.at),
      restarts: { on: ctx.addons.enabled('restarts'), canEdit: env.can(account, 'shutdown'), list: store.restarts.filter((r) => !r.done).sort((a, b) => a.at - b.at), recent: store.restarts.filter((r) => r.done).slice(-5).reverse(), presets: SHUTDOWN_PRESETS.map((p) => ({ key: p.key, label: p.label })), countdowns: COUNTDOWNS },
      lock: { on: ctx.addons.enabled('stafflock'), canEdit: env.can(account, 'shutdown'), state: store.lock || { on: false }, minRank: ctx.addons.settings('stafflock').minRank },
    });
  }
  const op = str(body.op, 20);
  if (op === 'specials') {
    need(env, 'announce');
    const r = await require('./community').setSpecials(ctx, client, { title: str(body.title, 40), items: Array.isArray(body.items) ? body.items : [], by: account.name, announce: body.announce === true });
    record(account.name, 'Specials changed', r.specials.items.map((x) => x.name).join(', ') || 'cleared');
    return reply(200, { ok: true, message: `Specials saved.${r.problems.length ? ` The game didn't get them: ${r.problems[0]}` : ' The game shows them within a minute.'}` });
  }
  if (op === 'restart') {
    need(env, 'shutdown');
    const game = require('./game');
    const r = game.scheduleRestart(ctx, { at: Number(body.at), universeId: str(body.universeId, 20) || 'main', preset: str(body.preset, 20), customText: str(body.customText, 200), seconds: Number(body.seconds), repeat: str(body.repeat, 10) || 'none', by: account.name });
    const when = new Date(r.at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    record(account.name, 'Restart booked', `${when}${r.repeat !== 'none' ? ` (${r.repeat})` : ''}`);
    return reply(200, { ok: true, message: `Restart booked for ${when}${r.repeat !== 'none' ? `, then ${r.repeat}` : ''}. Players get warnings 10, 5 and 1 minutes before.` });
  }
  if (op === 'booklock') {
    need(env, 'shutdown');
    const r = require('./game').scheduleLock(ctx, { at: Number(body.at), on: body.on === true, message: str(body.message, 150), repeat: str(body.repeat, 10) || 'none', by: account.name });
    const when = new Date(r.at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    record(account.name, r.on ? 'Staff-only mode booked' : 'Opening booked', `${when}${r.repeat !== 'none' ? ` (${r.repeat})` : ''}`);
    return reply(200, { ok: true, message: `Booked: ${r.on ? 'staff only' : 'open to everyone'} at ${when}${r.repeat !== 'none' ? `, then ${r.repeat}` : ''}.` });
  }
  if (op === 'cancellock') {
    need(env, 'shutdown');
    require('./game').cancelLock(ctx, str(body.id, 20));
    record(account.name, 'Staff-only booking cancelled', '');
    return reply(200, { ok: true, message: 'Cancelled.' });
  }
  if (op === 'cancelrestart') {
    need(env, 'shutdown');
    const r = require('./game').cancelRestart(ctx, str(body.id, 20));
    record(account.name, 'Restart cancelled', new Date(r.at).toLocaleString('en-GB', { timeZone: 'Europe/London' }));
    return reply(200, { ok: true, message: `Cancelled.${r.repeat !== 'none' ? ' It won\'t repeat either.' : ''}` });
  }
  if (op === 'lock') {
    need(env, 'shutdown');
    const on = body.on === true;
    const lock = await require('./game').setLock(ctx, client, { on, by: account.name, message: str(body.message, 150) });
    record(account.name, on ? 'Game set to staff only' : 'Game opened to everyone', '');
    return reply(200, { ok: true, message: `${on ? 'Staff-only mode is on. Only staff can join the game now.' : 'The game is open to everyone again.'}${lock.missed.length ? ` But ${lock.missed.length === 1 ? "one game didn't" : `${lock.missed.length} games didn't`} get it (Roblox isn't answering): press it again in a minute.` : ''}` });
  }
  throw new UserError('Unknown change.');
}

// ------------------------------------------------------------ ticket transcripts

async function transcriptRoute(env, body, POST, reply) {
  const { ctx, url } = env;
  need(env, 'lists', 'discordtools');
  const id = str(url.searchParams.get('id') || '', 10);
  const guild = str(url.searchParams.get('guild') || '', 25);
  const sctx = env.sctx || ctx;
  const item = (sctx.tickets || ctx.tickets).get(id);
  if (!item) throw new UserError('That ticket no longer exists.');
  const support = require('./support');
  const text = support.readTranscript(support.ticketTranscriptName({ ...item, guildId: item.guildId || guild || null }));
  if (text === null) throw new UserError("There's no saved copy of that ticket (it was closed before v35, or is still open).");
  return reply(200, { id: item.id, text });
}

module.exports = {
  '/api/approvals': approvals,
  '/api/bugs': bugs,
  '/api/partners': partners,
  '/api/cafegame': cafeGame,
  '/api/transcript': transcriptRoute,
};
