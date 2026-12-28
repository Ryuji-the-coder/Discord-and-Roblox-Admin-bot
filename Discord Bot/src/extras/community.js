'use strict';

/** Live player count, game update posts, giveaways, invite tracker, birthdays, reviews, milestones and booster perks. */

const { UserError, findMember } = require('../errors');
const C = require('../staffplus/common');
const { xs, newId } = require('./store');

const { esc, DAY } = C;

const universes = (root) => [...new Set([root.config.universeId, ...(root.config.gameUniverseIds || [])].filter(Boolean).map(String))];

// ---------------------------------------------------------------- live player count

async function totalPlayers(root) {
  let total = 0;
  let any = false;
  for (const u of universes(root)) {
    const g = await root.roblox.getGame(u).catch(() => null);
    if (g && Number.isFinite(g.playing)) {
      total += g.playing;
      any = true;
    }
  }
  return any ? total : null;
}

async function updatePlayerCount(ctx, client) {
  if (!ctx.addons.enabled('playercount')) return null;
  const s = ctx.addons.settings('playercount');
  const count = await totalPlayers(C.rootOf(ctx));
  if (count === null) return null;
  const name = (count === 0 && s.closedText ? s.closedText : s.format.replace(/\{count\}/gi, String(count))).slice(0, 100);
  const ch = client && client.channels ? await client.channels.fetch(String(s.channelId)).catch(() => null) : null;
  if (!ch || typeof ch.setName !== 'function') return null;
  if (ch.name === name) return name;
  await ch.setName(name, 'Live player count').catch((err) => console.warn(`[player count] Couldn't rename the channel: ${err.message}`));
  return name;
}

// ---------------------------------------------------------------- game update posts

async function checkGameUpdates(rootCtx, client, sctxs) {
  const store = xs(rootCtx);
  const posted = [];
  for (const u of universes(rootCtx)) {
    const g = await rootCtx.roblox.getGame(u).catch(() => null);
    if (!g || !g.updated) continue;
    const before = store.gameUpdated[u];
    store.gameUpdated[u] = g.updated;
    if (!before || before === g.updated || Date.parse(g.updated) <= Date.parse(before)) continue;
    posted.push(g.name);
    const url = g.rootPlaceId ? `https://www.roblox.com/games/${g.rootPlaceId}` : null;
    for (const sctx of sctxs) {
      if (!sctx.addons.enabled('gameupdates')) continue;
      const s = sctx.addons.settings('gameupdates');
      const e = new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle(`🆕 ${g.name} has been updated`.slice(0, 250)).setDescription(`${esc(s.message)}${url ? `\n\n[Play now](${url})` : ''}`).setTimestamp(Date.parse(g.updated) || Date.now());
      await C.post(client, s.channelId, { content: s.ping ? `<@&${s.ping}>` : undefined, embeds: [e], allowedMentions: { roles: s.ping ? [s.ping] : [], parse: [] } }, { keep: 720 });
    }
  }
  store.save();
  return posted;
}

// ---------------------------------------------------------------- giveaways

/** "30m", "2h", "1d", "1d12h", "1w" -> milliseconds */
function parseDuration(text) {
  const s = String(text || '').toLowerCase().replace(/\s+/g, '');
  const parts = [...s.matchAll(/(\d+)(w|d|h|m)/g)];
  if (!parts.length || parts.map((p) => p[0]).join('') !== s) throw new UserError('Write how long like 30m, 2h, 1d or 1d12h.');
  const ms = parts.reduce((t, [, n, u]) => t + Number(n) * { w: 7 * DAY, d: DAY, h: 3600_000, m: 60_000 }[u], 0);
  if (ms < 60_000) throw new UserError('At least 1 minute.');
  if (ms > 30 * DAY) throw new UserError('Up to 30 days.');
  return ms;
}

function giveawayMessage(g) {
  const unix = Math.floor(g.endsAt / 1000);
  const rules = [g.rules.mustVerify ? 'used /verify' : '', g.rules.mustBeInGroup ? 'in the Roblox group' : '', g.rules.minDays ? `in this server for ${g.rules.minDays}+ days` : ''].filter(Boolean);
  const e = new C.EmbedBuilder().setColor(g.ended ? C.COLORS.neutral : C.COLORS.ok).setTitle(`🎁 ${g.prize}`.slice(0, 250));
  if (g.ended) {
    e.setDescription(`${g.winnerIds.length ? `**Winner${g.winnerIds.length === 1 ? '' : 's'}:** ${g.winnerIds.map((id) => `<@${id}>`).join(', ')}` : 'Nobody entered, so there is no winner.'}\n\nEnded <t:${unix}:R> · ${g.entrants.length} entr${g.entrants.length === 1 ? 'y' : 'ies'}`);
  } else {
    e.setDescription(`Press **Enter** to join!\n\n**Winners:** ${g.winners}\n**Ends:** <t:${unix}:R> (<t:${unix}:f>)${rules.length ? `\n**To enter you must be:** ${rules.join(', ')}` : ''}\n\n${g.entrants.length} entr${g.entrants.length === 1 ? 'y' : 'ies'} so far`);
  }
  e.setFooter({ text: `Giveaway ${g.id}` });
  return { embeds: [e], components: g.ended ? [] : [C.row(C.btn(`ao|giveaways|enter|${g.id}`, 'Enter', C.ButtonStyle.Success, '🎉'))], allowedMentions: { users: g.ended ? g.winnerIds : [], parse: [] } };
}

function makeGiveaway(ctx, { guildId, prize, durationMs, winners, by }) {
  const p = String(prize || '').trim().slice(0, 200);
  if (!p) throw new UserError('Say what the prize is.');
  const s = ctx.addons.settings('giveaways');
  const g = { id: newId(), guildId: String(guildId), prize: p, endsAt: Date.now() + durationMs, winners: Math.max(1, Math.min(20, Number(winners) || 1)), entrants: [], ended: false, winnerIds: [], by: String(by || ''), rules: { mustVerify: s.mustVerify, mustBeInGroup: s.mustBeInGroup, minDays: s.minDays } };
  xs(ctx).giveaways.push(g);
  xs(ctx).save();
  return g;
}

/** Enter or leave. Returns { giveaway, entered }. */
async function enterGiveaway(ctx, id, member) {
  const g = xs(ctx).giveaways.find((x) => x.id === id);
  if (!g) throw new UserError('That giveaway no longer exists.');
  if (g.ended || Date.now() > g.endsAt) throw new UserError('That giveaway has ended.');
  const uid = member.id || member.user.id;
  const i = g.entrants.indexOf(uid);
  if (i >= 0) {
    g.entrants.splice(i, 1);
    xs(ctx).save();
    return { giveaway: g, entered: false };
  }
  const root = C.rootOf(ctx);
  const link = C.linkOf(root, uid);
  if (g.rules.mustVerify && !link) throw new UserError('You need to link your Roblox account first: type `/verify` with your Roblox username.');
  if (g.rules.mustBeInGroup) {
    if (!link) throw new UserError('You need to link your Roblox account first: type `/verify` with your Roblox username.');
    const m = await root.roblox.getMembership(link.robloxId).catch(() => null);
    if (!m) throw new UserError('You need to be in the Roblox group to enter.');
  }
  if (g.rules.minDays && member.joinedTimestamp && Date.now() - member.joinedTimestamp < g.rules.minDays * DAY) throw new UserError(`You need to have been in this server for ${g.rules.minDays} days to enter.`);
  g.entrants.push(uid);
  xs(ctx).save();
  return { giveaway: g, entered: true };
}

function draw(list, n, exclude = []) {
  const pool = list.filter((x) => !exclude.includes(x));
  const out = [];
  while (pool.length && out.length < n) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}

async function endGiveaway(ctx, client, g, { reroll = false } = {}) {
  const guild = client && client.guilds ? client.guilds.cache.get(g.guildId) : null;
  let pool = g.entrants;
  if (guild && guild.members) {
    const still = [];
    // v52.1: only leave out people Discord says have left. If Discord isn't answering, they stay in the draw.
    for (const id of g.entrants) if (await findMember(guild, id).catch(() => true)) still.push(id);
    pool = still;
  }
  // A re-draw picks new winners, never the same people again
  const before = reroll ? [...g.winnerIds, ...(g.pastWinners || [])] : [];
  if (reroll) g.pastWinners = before;
  g.winnerIds = draw(pool, g.winners, before);
  g.ended = true;
  xs(ctx).save();
  await C.editPosted(client, g.channelId, g.messageId, giveawayMessage(g), { keep: 1440 });
  if (g.winnerIds.length) {
    await C.post(client, g.channelId, { content: `🎉 Congratulations ${g.winnerIds.map((id) => `<@${id}>`).join(', ')}! You won **${esc(g.prize)}**.${reroll ? ' (re-drawn)' : ''} A staff member will be in touch.`, allowedMentions: { users: g.winnerIds, parse: [] } }, { keep: 1440 });
  }
  return g.winnerIds;
}

async function endDueGiveaways(ctx, client, now = Date.now()) {
  const due = xs(ctx).giveaways.filter((g) => !g.ended && g.endsAt <= now);
  for (const g of due) await endGiveaway(ctx, client, g);
  return due.length;
}

// ---------------------------------------------------------------- invite tracker

async function cacheInvites(ctx, guild) {
  if (!guild || !guild.invites || typeof guild.invites.fetch !== 'function') return false;
  const list = await guild.invites.fetch().catch(() => null);
  if (!list) return false;
  const store = xs(ctx);
  store.inviteUses[guild.id] = Object.fromEntries([...list.values()].map((i) => [i.code, { uses: i.uses || 0, inviterId: i.inviter ? i.inviter.id : i.inviterId || null }]));
  store.save();
  return true;
}

/** Works out who invited a new member. Returns { inviterId, fake } or null. */
async function onJoinInvite(ctx, client, member) {
  if (!ctx.addons.enabled('invites')) return null;
  const guild = member.guild;
  const store = xs(ctx);
  const before = store.inviteUses[guild.id] || {};
  const list = await guild.invites.fetch().catch(() => null);
  if (!list) return null;
  let used = null;
  for (const inv of list.values()) {
    const old = before[inv.code];
    if ((inv.uses || 0) > (old ? old.uses : 0)) {
      used = inv;
      break;
    }
  }
  if (!used) {
    // a one-use invite disappears when it's used
    const goneCodes = Object.keys(before).filter((c) => !list.has(c));
    if (goneCodes.length === 1) used = { code: goneCodes[0], inviter: { id: before[goneCodes[0]].inviterId } };
  }
  store.inviteUses[guild.id] = Object.fromEntries([...list.values()].map((i) => [i.code, { uses: i.uses || 0, inviterId: i.inviter ? i.inviter.id : i.inviterId || null }]));
  const inviterId = used && used.inviter ? used.inviter.id : null;
  if (!inviterId || inviterId === member.id) {
    store.save();
    return null;
  }
  const s = ctx.addons.settings('invites');
  const fake = s.minAccountDays > 0 && Date.now() - member.user.createdTimestamp < s.minAccountDays * DAY;
  const counts = (store.inviteCounts[guild.id] = store.inviteCounts[guild.id] || {});
  const c = (counts[inviterId] = counts[inviterId] || { joins: 0, left: 0, fake: 0 });
  c.joins += 1;
  if (fake) c.fake += 1;
  (store.joinedBy[guild.id] = store.joinedBy[guild.id] || {})[member.id] = { inviterId, fake };
  store.save();
  if (s.channelId) {
    const real = c.joins - c.left - c.fake;
    await C.post(client, s.channelId, { content: `👋 <@${member.id}> joined, invited by <@${inviterId}> (${real} invite${real === 1 ? '' : 's'})${fake ? ' · new account, not counted' : ''}.`, allowedMentions: { parse: [] } });
  }
  return { inviterId, fake };
}

function onLeaveInvite(ctx, member) {
  if (!ctx.addons.enabled('invites')) return null;
  const store = xs(ctx);
  const j = store.joinedBy[member.guild.id] && store.joinedBy[member.guild.id][member.id];
  if (!j) return null;
  const c = store.inviteCounts[member.guild.id] && store.inviteCounts[member.guild.id][j.inviterId];
  if (c && !j.fake) c.left += 1;
  delete store.joinedBy[member.guild.id][member.id];
  store.save();
  return j.inviterId;
}

function inviteStats(ctx, guildId, userId) {
  const c = ((xs(ctx).inviteCounts[guildId] || {})[userId]) || { joins: 0, left: 0, fake: 0 };
  return { ...c, real: Math.max(0, c.joins - c.left - c.fake) };
}

function inviteBoard(ctx, guildId) {
  return Object.entries(xs(ctx).inviteCounts[guildId] || {}).map(([id, c]) => ({ id, real: Math.max(0, c.joins - c.left - c.fake), ...c })).filter((x) => x.real > 0).sort((a, b) => b.real - a.real).slice(0, 10);
}

// ---------------------------------------------------------------- birthdays

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function setBirthday(ctx, userId, day, month) {
  const d = Number(day);
  const m = Number(month);
  if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= MONTH_DAYS[m - 1])) throw new UserError("That date doesn't exist.");
  xs(ctx).birthdays[String(userId)] = { d, m };
  xs(ctx).save();
  return `${d} ${MONTHS[m - 1]}`;
}

function birthdaysOn(ctx, y, m, d) {
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return Object.entries(xs(ctx).birthdays).filter(([, b]) => (b.m === m && b.d === d) || (!leap && m === 2 && d === 28 && b.m === 2 && b.d === 29)).map(([id]) => id);
}

function upcomingBirthdays(ctx, guildMemberIds, now = Date.now(), days = 30) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const t = C.londonParts(now + i * DAY);
    for (const id of birthdaysOn(ctx, t.y, t.m, t.d)) if (!guildMemberIds || guildMemberIds.has(id)) out.push({ id, d: t.d, m: t.m, inDays: i });
  }
  return out;
}

/** Gives the birthday role. Returns the people to try again because Discord wasn't answering. */
async function giveRole(guild, ids, roleId) {
  const again = [];
  for (const id of ids) {
    try {
      const m = await findMember(guild, id);
      if (m) await m.roles.add(roleId, 'Birthday');
    } catch (err) {
      if (require('../outbox').notAnswering(err)) again.push(id);
    }
  }
  return again;
}

async function postBirthdays(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('birthdays')) return [];
  const s = ctx.addons.settings('birthdays');
  const t = C.londonParts(now);
  const guildId = ctx.guildId || ctx.config.serverId;
  const guild = client && client.guilds ? client.guilds.cache.get(String(guildId)) : null;
  const store = xs(ctx);
  // Take yesterday's birthday role away
  const roles = store.birthdayRoles[guildId];
  if (roles && roles.date !== t.date && guild) {
    const left = []; // v52.1: Discord didn't answer: try these again next time
    for (const id of roles.given) {
      try {
        const m = await findMember(guild, id);
        if (m && s.roleId) await m.roles.remove(s.roleId, 'Birthday over');
      } catch (err) {
        if (err.code !== 10011 && err.code !== 50013) left.push(id);
      }
    }
    if (left.length) store.birthdayRoles[guildId] = { date: roles.date, given: left };
    else delete store.birthdayRoles[guildId];
    if (left.length !== roles.given.length) store.save();
  }
  // v52.2: birthday roles Discord didn't take the first time
  const wait = store.birthdayRoles[guildId];
  if (wait && wait.date === t.date && (wait.todo || []).length && guild && s.roleId) {
    const todo = await giveRole(guild, wait.todo, s.roleId);
    if (todo.length !== wait.todo.length) {
      wait.todo = todo;
      store.save();
    }
  }
  if (t.time < s.time || !store.once(`bday:${guildId}:${t.date}`)) return [];
  const ids = [];
  for (const id of birthdaysOn(ctx, t.y, t.m, t.d)) {
    if (guild && !(await findMember(guild, id).catch(() => true))) continue;
    ids.push(id);
  }
  if (!ids.length) return [];
  await C.post(client, s.channelId, { content: `🎂 Happy birthday ${ids.map((id) => `<@${id}>`).join(', ')}! Have a wonderful day from everyone here. ☕`, allowedMentions: { users: ids, parse: [] } }, { keep: 600 });
  if (s.roleId && guild) {
    const todo = await giveRole(guild, ids, s.roleId);
    const waiting = store.birthdayRoles[guildId] ? store.birthdayRoles[guildId].given : [];
    store.birthdayRoles[guildId] = { date: t.date, given: [...new Set([...ids, ...waiting])], todo };
    store.save();
  }
  return ids;
}

// ---------------------------------------------------------------- reviews

const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

function reviewSummary(ctx, guildId) {
  const list = xs(ctx).reviews.filter((r) => r.guildId === String(guildId) && !r.removed);
  return { count: list.length, average: list.length ? Math.round((list.reduce((t, r) => t + r.stars, 0) / list.length) * 10) / 10 : null };
}

function reviewMessage(ctx, r) {
  const sum = reviewSummary(ctx, r.guildId);
  return {
    embeds: [new C.EmbedBuilder().setColor(r.stars >= 4 ? C.COLORS.ok : r.stars === 3 ? C.COLORS.warn : C.COLORS.danger).setTitle(`${stars(r.stars)}  Review #${r.n}`).setDescription(`${esc(r.text)}\n\n— **${esc(r.name)}**`).setFooter({ text: `Average ${sum.average} ★ from ${sum.count} review${sum.count === 1 ? '' : 's'}` }).setTimestamp(r.at)],
    components: [C.row(C.btn(`ao|reviews|remove|${r.id}`, 'Remove (mods)', C.ButtonStyle.Secondary, '🗑️'))],
  };
}

function addReview(ctx, { guildId, userId, name, starsGiven, text }) {
  const n = Number(starsGiven);
  if (!(n >= 1 && n <= 5)) throw new UserError('Pick 1 to 5 stars.');
  const words = String(text || '').replace(/\s+/g, ' ').trim();
  if (words.length < 5) throw new UserError('Write a few words about your visit.');
  if (/https?:\/\/|discord\.gg/i.test(words)) throw new UserError("Reviews can't have links in them.");
  const store = xs(ctx);
  const last = store.reviews.filter((r) => r.userId === String(userId) && r.guildId === String(guildId) && !r.removed).sort((a, b) => b.at - a.at)[0];
  if (last && Date.now() - last.at < 30 * DAY) throw new UserError(`You can leave one review every 30 days. You can review again <t:${Math.floor((last.at + 30 * DAY) / 1000)}:R>.`);
  const r = { id: newId(), n: store.reviews.filter((x) => x.guildId === String(guildId)).length + 1, guildId: String(guildId), userId: String(userId), name: String(name).slice(0, 40), stars: n, text: words.slice(0, 600), at: Date.now(), removed: false };
  store.reviews.push(r);
  store.save();
  return r;
}

// ---------------------------------------------------------------- milestones

async function checkMilestones(ctx, client, guild) {
  if (!ctx.addons.enabled('milestones')) return [];
  const s = ctx.addons.settings('milestones');
  const root = C.rootOf(ctx);
  const store = xs(ctx);
  const gid = ctx.guildId || ctx.config.serverId;
  const hits = [];
  const check = async (key, value, step, text) => {
    if (!step || !Number.isFinite(value)) return;
    const reached = Math.floor(value / step);
    const k = `${gid}:${key}`;
    if (store.milestones[k] === undefined) {
      store.milestones[k] = reached; // first look: just remember
      return;
    }
    if (reached > store.milestones[k] && reached > 0) {
      store.milestones[k] = reached;
      const n = reached * step;
      hits.push(text(n));
    }
  };
  const info = await root.roblox.getGroupInfo().catch(() => null);
  if (info) await check('group', info.memberCount, s.groupStep, (n) => `🎉 **${info.name || 'The group'}** just reached **${n.toLocaleString('en-GB')} members**! Thank you all for being part of the cafe. ☕`);
  if (guild) await check('discord', guild.memberCount, s.discordStep, (n) => `🎉 This Discord server just reached **${n.toLocaleString('en-GB')} members**! Welcome, everyone.`);
  for (const u of universes(root)) {
    const g = await root.roblox.getGame(u).catch(() => null);
    if (g) await check(`visits:${u}`, g.visits, s.visitsStep, (n) => `🎉 **${g.name}** just passed **${n.toLocaleString('en-GB')} visits**! Thanks for playing.`);
  }
  store.save();
  for (const text of hits) await C.post(client, s.channelId, { content: text }, { keep: 1440 });
  return hits;
}

// ---------------------------------------------------------------- booster perks

const BOOSTER_STORE = 'AdminBot_Boosters'; // must match BoosterPerks in the game

async function syncBoosters(ctx, client, guild) {
  if (!ctx.addons.enabled('boosters') || !guild) return null;
  const root = C.rootOf(ctx);
  const role = guild.roles && guild.roles.premiumSubscriberRole;
  let ids = [];
  if (guild.members && typeof guild.members.fetch === 'function') {
    let all = null;
    try {
      all = await guild.members.fetch();
    } catch (err) {
      if (require('../outbox').notAnswering(err) || !role) return null; // v52.2: can't tell who's boosting: keep the last list
    }
    if (all) ids = [...all.values()].filter((m) => m.premiumSinceTimestamp).map((m) => m.id);
    else if (role) ids = [...role.members.keys()];
  }
  const store = xs(ctx);
  store.boosters[guild.id] = ids;
  store.save();
  if (!ctx.addons.settings('boosters').gameTag || !root.cloud || !root.cloud.configured) return ids;
  // Everyone boosting any of our servers, as Roblox IDs (only people who used /verify)
  const robloxIds = [...new Set(Object.values(store.boosters).flat().map((d) => C.linkOf(root, d)).filter(Boolean).map((l) => l.robloxId))];
  for (const u of universes(root)) await root.cloud.setDataStoreValue(u, BOOSTER_STORE, 'list', { v: 1, updated: Math.floor(Date.now() / 1000), ids: robloxIds }).catch((err) => console.warn(`[booster perks] Couldn't save the booster list for game ${u}: ${err.message}`));
  return ids;
}

async function onMemberUpdate(ctx, client, before, after) {
  if (!ctx.addons.enabled('boosters')) return null;
  const was = Boolean(before && before.premiumSinceTimestamp);
  const now = Boolean(after.premiumSinceTimestamp);
  if (was === now) return null;
  const s = ctx.addons.settings('boosters');
  if (now && s.channelId) await C.post(client, s.channelId, { content: s.thanks.replace(/\{user\}/gi, `<@${after.id}>`), allowedMentions: { users: [after.id], parse: [] } }, { keep: 1440 });
  await syncBoosters(ctx, client, after.guild);
  return now ? 'boosted' : 'stopped';
}

module.exports = {
  totalPlayers, updatePlayerCount, checkGameUpdates, parseDuration, giveawayMessage, makeGiveaway, enterGiveaway, endGiveaway, endDueGiveaways,
  cacheInvites, onJoinInvite, onLeaveInvite, inviteStats, inviteBoard, setBirthday, birthdaysOn, upcomingBirthdays, postBirthdays, MONTHS,
  reviewSummary, reviewMessage, addReview, stars, checkMilestones, syncBoosters, onMemberUpdate, BOOSTER_STORE, universes,
};
