'use strict';

/** Moderation helpers (strike ladder, strike expiry, daily digest, saved replies, ticket ratings, exit feedback) and the suggestion box. */

const { UserError } = require('../errors');
const C = require('./common');
const { newId } = require('./store');

const { DAY, sp, esc, plural } = C;

// ---------- strike ladder ----------

function parseLadder(text) {
  const steps = {};
  for (const raw of String(text || '').split('\n')) {
    const m = raw.trim().match(/^(\d{1,3})\s*[:=)-]\s*(.+)$/);
    if (m) steps[Number(m[1])] = m[2].trim().slice(0, 200);
  }
  return steps;
}

/** The suggested next step for someone who now has this many strikes, or ''. */
function nextStep(ctx, total) {
  const root = C.rootOf(ctx);
  if (!root.addons || !root.addons.enabled('modtools')) return '';
  const steps = parseLadder(root.addons.settings('modtools').ladder);
  const keys = Object.keys(steps).map(Number).filter((k) => k <= total).sort((a, b) => b - a);
  return keys.length ? steps[keys[0]] : '';
}

// ---------- strike expiry ----------

async function expireStrikes(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('modtools') || !root.strikes) return 0;
  const days = root.addons.settings('modtools').strikeDays;
  if (!days) return 0;
  let removed = 0;
  const names = [];
  for (const key of Object.keys(root.strikes.data)) {
    const gone = root.strikes.removeWhere(key, (s) => now - s.at > days * DAY);
    if (gone.length) {
      removed += gone.length;
      names.push(`${gone[0].name || key} (${gone.length})`);
      if (root.history) root.history.add(key, { action: 'Strikes expired', details: `${plural(gone.length, 'strike')} older than ${days} days`, name: gone[0].name || '', moderatorTag: 'Automatic' });
    }
  }
  if (removed) await C.tellManagers(ctx, client, `${plural(removed, 'strike')} expired`, `Older than ${days} days: ${names.slice(0, 30).map(esc).join(', ')}`, C.COLORS.neutral);
  return removed;
}

// ---------- daily digest ----------

function digestText(ctx, now = Date.now()) {
  const root = C.rootOf(ctx);
  const store = sp(ctx);
  const since = now - DAY;
  const sessions = (root.sessionLog ? root.sessionLog.items : []).filter((s) => s.at >= since);
  const strikes = Object.values(root.strikes ? root.strikes.data : {}).flat().filter((s) => s.at >= since);
  const lines = [];
  lines.push(`**Sessions:** ${sessions.length ? sessions.map((s) => `${s.type === 'training' ? 'training' : 'shift'} by ${esc(s.host ? s.host.name : '?')}`).join(', ') : 'none'}`);
  const ghosts = store.ghosts.filter((g) => g.at >= since);
  if (ghosts.length) lines.push(`**Ghost shifts:** ${ghosts.map((g) => `${esc(g.host)} (${g.why})`).join(', ')}`);
  const noShows = store.noShows.filter((n) => n.at >= since);
  if (noShows.length) lines.push(`**No-shows:** ${noShows.map((n) => esc(n.name)).join(', ')}`);
  lines.push(`**Strikes given:** ${strikes.length}`);
  const waiting = [];
  if (root.loa) waiting.push(`${root.loa.items.filter((x) => x.status === 'pending').length} leave`);
  if (root.applications && root.applications.items) waiting.push(`${root.applications.items.filter((x) => x.status === 'pending').length} applications`);
  if (root.promotions) waiting.push(`${root.promotions.pending().length} promotions`);
  if (root.tickets && root.tickets.items) waiting.push(`${root.tickets.items.filter((x) => x.status === 'open').length} open tickets`);
  if (waiting.length) lines.push(`**Waiting for a decision:** ${waiting.join(' · ')}`);
  const newIdeas = store.suggestions.filter((x) => x.at >= since).length;
  if (newIdeas) lines.push(`**New suggestions:** ${newIdeas}`);
  const kudos = store.kudos.filter((k) => k.at >= since).length;
  if (kudos) lines.push(`**Kudos given:** ${kudos} 💙`);
  const ratings = store.ratings.filter((r) => r.at >= since);
  if (ratings.length) lines.push(`**Ticket ratings:** ${(ratings.reduce((t, r) => t + r.stars, 0) / ratings.length).toFixed(1)} ★ from ${ratings.length}`);
  return lines.join('\n');
}

async function sendDigest(ctx, client, now = Date.now(), force = false) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('modtools')) return 0;
  const s = root.addons.settings('modtools');
  const ids = String(s.digestIds || '').split(/[\s,]+/).filter((x) => /^\d{15,25}$/.test(x));
  if (!ids.length || (!s.digestTime && !force)) return 0;
  if (!force) {
    const t = C.londonParts(now);
    if (t.time < s.digestTime || !sp(ctx).once(`digest:${t.date}`)) return 0;
  }
  const e = new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('☕ Your daily cafe digest').setDescription(digestText(ctx, now)).setFooter({ text: 'The last 24 hours' }).setTimestamp(now);
  let sent = 0;
  for (const id of ids.slice(0, 10)) if (await C.dm(client, id, { embeds: [e] }, { keep: 720 })) sent += 1;
  return sent;
}

// ---------- saved replies ----------

function setReplies(ctx, list) {
  const clean = (Array.isArray(list) ? list : [])
    .map((r) => ({ id: r.id || newId(), name: String(r.name || '').trim().slice(0, 50), text: String(r.text || '').replace(/\r/g, '').trim().slice(0, 1800) }))
    .filter((r) => r.name && r.text)
    .slice(0, 50);
  const names = new Set();
  for (const r of clean) {
    if (names.has(r.name.toLowerCase())) throw new UserError(`Two saved replies are called "${r.name}".`);
    names.add(r.name.toLowerCase());
  }
  sp(ctx).replies = clean;
  sp(ctx).save();
  return clean;
}

// ---------- ticket ratings ----------

async function askRating(ctx, client, ticket) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('modtools') || !root.addons.settings('modtools').ticketRatings) return false;
  return C.dm(client, ticket.discordId, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('How did we do?').setDescription(`Your ticket ${ticket.id} was closed. How happy are you with the help you got?`)],
    components: [C.row(...[1, 2, 3, 4, 5].map((n) => C.btn(`ao|modtools|rate|${ticket.id}.${n}`, '★'.repeat(n), n >= 4 ? C.ButtonStyle.Success : C.ButtonStyle.Secondary)))],
  });
}

function rate(ctx, ticketId, stars, discordId) {
  const store = sp(ctx);
  if (store.ratings.some((r) => r.ticketId === ticketId && r.discordId === String(discordId))) throw new UserError('You already rated this ticket. Thank you!');
  const n = Math.max(1, Math.min(5, Number(stars) || 0));
  const root = C.rootOf(ctx);
  const t = root.tickets && root.tickets.items ? root.tickets.items.find((x) => x.id === ticketId) : null;
  store.ratings.push({ ticketId, discordId: String(discordId), stars: n, at: Date.now(), closedBy: t ? t.closedBy : '' });
  store.save();
  return n;
}

// ---------- exit feedback ----------

async function saveExit(ctx, client, { robloxId, text }) {
  const store = sp(ctx);
  const r = store.roster[String(robloxId)] || {};
  const item = { robloxId: Number(robloxId), name: r.name || String(robloxId), text: String(text || '').trim().slice(0, 1500), at: Date.now() };
  if (!item.text) throw new UserError('Write a little feedback first.');
  store.exits.push(item);
  store.save();
  await C.tellManagers(ctx, client, `Feedback from ${item.name} (left the staff team)`, esc(item.text), C.COLORS.neutral);
  return item;
}

// ---------- suggestion box ----------

const STATUS = { open: '🗳️ Open', planned: '🛠️ Planned', done: '✅ Done', declined: '❌ Declined' };

function suggestionMessage(x) {
  const e = new C.EmbedBuilder()
    .setColor(x.status === 'done' ? C.COLORS.ok : x.status === 'declined' ? C.COLORS.neutral : x.status === 'planned' ? C.COLORS.info : C.COLORS.warn)
    .setTitle(`💡 Suggestion #${x.n}`)
    .setDescription(esc(x.text))
    .addFields({ name: 'From', value: x.anonymous ? 'Anonymous' : `<@${x.by}>`, inline: true }, { name: 'Status', value: STATUS[x.status] || x.status, inline: true }, { name: 'Upvotes', value: String(x.votes.length), inline: true });
  if (x.reply) e.addFields({ name: 'Reply from management', value: esc(x.reply).slice(0, 1000) });
  return { embeds: [e], components: x.status === 'open' || x.status === 'planned' ? [C.row(C.btn(`ao|suggestions|up|${x.id}`, `Upvote (${x.votes.length})`, C.ButtonStyle.Secondary, '👍'))] : [], allowedMentions: { parse: [] } };
}

function addSuggestion(ctx, { text, by, byName, anonymous }) {
  const t = String(text || '').trim();
  if (t.length < 5) throw new UserError('Write a bit more so people know what you mean.');
  const store = sp(ctx);
  if (store.suggestions.filter((x) => x.by === String(by) && Date.now() - x.at < DAY).length >= 3) throw new UserError('You can send up to 3 suggestions a day.');
  const n = (store.suggestions.reduce((m, x) => Math.max(m, x.n || 0), 0) || 0) + 1;
  const x = { id: newId(), n, text: t.slice(0, 1500), by: String(by), byName: String(byName || '').slice(0, 60), anonymous: Boolean(anonymous), at: Date.now(), votes: [], status: 'open', reply: '' };
  store.suggestions.push(x);
  store.save();
  return x;
}

function upvote(ctx, id, discordId) {
  const x = sp(ctx).suggestions.find((s) => s.id === id);
  if (!x) throw new UserError('That suggestion no longer exists.');
  const i = x.votes.indexOf(String(discordId));
  if (i >= 0) x.votes.splice(i, 1);
  else x.votes.push(String(discordId));
  sp(ctx).save();
  return { suggestion: x, added: i < 0 };
}

async function setSuggestionStatus(ctx, client, id, status, reply) {
  const x = sp(ctx).suggestions.find((s) => s.id === id);
  if (!x) throw new UserError('That suggestion no longer exists.');
  if (!STATUS[status]) throw new UserError('Pick a status.');
  x.status = status;
  if (reply !== undefined) x.reply = String(reply || '').trim().slice(0, 500);
  sp(ctx).save();
  await C.editPosted(client, x.channelId, x.messageId, suggestionMessage(x));
  if (!x.anonymous && status !== 'open') await C.dm(client, x.by, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle(`Your suggestion #${x.n}: ${STATUS[status]}`).setDescription(`${esc(x.text).slice(0, 500)}${x.reply ? `\n\n**Reply:** ${esc(x.reply)}` : ''}`)] });
  return x;
}

module.exports = { parseLadder, nextStep, expireStrikes, digestText, sendDigest, setReplies, askRating, rate, saveExit, STATUS, suggestionMessage, addSuggestion, upvote, setSuggestionStatus };
