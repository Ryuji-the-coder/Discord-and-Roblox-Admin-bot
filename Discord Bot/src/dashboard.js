'use strict';

/**
 * Web dashboard: a password-protected page served by the bot itself on
 * http://localhost:PORT. Only this computer can reach it, unless
 * DASHBOARD_ON_NETWORK=yes, which also lets devices on the same Wi-Fi or
 * Tailscale network open it at http://<this computer's IP>:PORT.
 * It calls the same Roblox/Discord functions as the slash commands.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { EmbedBuilder } = require('discord.js');
const { UserError } = require('./errors');
const { RobloxError } = require('./roblox');
const { loadTarget, assertManageable, assertAssignable, requireMember, findUser, requireGame } = require('./robloxActions');
const { ladder, nextRole, prevRole, findRole } = require('./ranks');
const { syncModerators } = require('./moderators');
const { getPoints } = require('./rankclaims');
const { sendDm } = require('./notify');
const { deviceName } = require('./features/security');
const { DATA_DIR } = require('./listStore');
const { writePrivate, keepDamaged } = require('./jsonFile');
const { makeTempPassword, DashboardUsers, PERMISSIONS, PRESETS, ACTION_PERMISSION } = require('./dashboardUsers');
const { COLORS, NO_REASON, buildLogEmbed, postLog, robloxName } = require('./util');
const { stats, groupDetails, gamesDetails, discordDetails, moreLists, historyCsv } = require('./dashboardData');
const { InviteStore, findDiscordMember, sendInviteDm, suggestUsername } = require('./dashboardInvites');
const { SHUTDOWN_PRESETS, COUNTDOWNS, DEFAULT_COUNTDOWN } = require('./shutdownPresets');
const { SESSION_TYPES, STARTS_IN, hostSession } = require('./hosting');
const { SessionLog, ScheduleStore, endSession, teamLine, shortWhen, timeOfDay, ROLES, REPEATS, REMINDER_MINUTES } = require('./sessions');
const { WatchList, TemplateStore } = require('./staffTools');
const { blacklistStore, syncBlacklist, readPending, removePending } = require('./quizcentre');
const { quizFor, clearCooldown, quizPage } = require('./quizDashboard');
const { liveServers, findInGame } = require('./liveServers');
const { listNotes, removeNote } = require('./notes');
const addonsMod = require('./addons');
const { ADDONS } = require('./addons/registry');
const { isOurServer, scopeCtx } = require('./servers');

// Actions that act on the Discord server picked at the top of the menu.
const SERVER_ACTIONS = new Set(['lockchannel', 'unlockchannel', 'slowmode', 'discordannounce', 'discordpost', 'addonrun']);
const loaMod = require('./addons/loa');
const appsMod = require('./addons/applications');
const ticketsMod = require('./addons/tickets');

const PAGE_DIR = path.join(__dirname, 'dashboard');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/features.js': ['features.js', 'text/javascript; charset=utf-8'],
  '/personal.js': ['personal.js', 'text/javascript; charset=utf-8'],
  '/big.js': ['big.js', 'text/javascript; charset=utf-8'],
  '/team.js': ['team.js', 'text/javascript; charset=utf-8'],
  '/custom.js': ['custom.js', 'text/javascript; charset=utf-8'],
  '/search.js': ['search.js', 'text/javascript; charset=utf-8'],
  '/botlog.js': ['botlog.js', 'text/javascript; charset=utf-8'],
  '/welcome.js': ['welcome.js', 'text/javascript; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/icon-maskable-512.png': ['icon-maskable-512.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
};
// Plain names for the dashboard activity log.
const ACTION_LABELS = {
  promote: 'Promote', demote: 'Demote', setrank: 'Set rank', groupkick: 'Group kick', groupban: 'Group ban', grouptempban: 'Group temp ban',
  groupunban: 'Group unban', acceptjoin: 'Accept join request', declinejoin: 'Decline join request', acceptalljoin: 'Accept all join requests',
  declinealljoin: 'Decline all join requests', bulkrank: 'Bulk rank change', bulkban: 'Bulk ban', bulkunban: 'Bulk unban', gameban: 'Game ban', gameunban: 'Game unban', gamekick: 'Game kick',
  gamewarn: 'Game warning', gameannounce: 'Game announcement', gameshutdown: 'Restart servers', shout: 'Group shout', discordannounce: 'Discord announcement',
  discordpost: 'Discord post', hostsession: 'Host a session', lockchannel: 'Lock channel', unlockchannel: 'Unlock channel', slowmode: 'Slowmode', unlink: 'Unlink Discord',
  strike: 'Strike', clearstrikes: 'Clear strikes', note: 'Staff note', dm: 'Discord DM', addmod: 'Add in-game moderator', removemod: 'Remove in-game moderator',
  resyncmods: 'Copy moderator list', endsession: 'Conclude a session', schedulesession: 'Book sessions', cancelsession: 'Cancel a booked session',
  claimslot: 'Claim a session slot', unclaimslot: 'Unclaim a session slot', removeclaim: 'Remove someone from a slot', stoprepeat: 'Stop a session repeating',
  savetemplate: 'Save announcement message', deletetemplate: 'Delete saved message', quizblacklist: 'Quiz blacklist', quizunblacklist: 'Remove from quiz blacklist',
  quizresync: 'Copy quiz blacklist', quizretake: 'Let them retake the quiz', quizpromote: 'Quiz Centre promotion', quizclearranked: 'Clear quiz waiting list',
  watch: 'Add to watchlist', unwatch: 'Remove from watchlist', removenote: 'Remove staff note',
  loadecide: 'Leave of absence decided', loaend: 'Leave of absence ended', appdecide: 'Application decided', ticketclose: 'Ticket closed', addonrun: 'Add-on run now',
};

/** The dashboard's own saved lists. index.js makes these; anything missing is made here. */
function ensureStores(ctx) {
  const features = require('./features');
  features.ensureFeatureStores(ctx);
  if (!ctx.sessionLog) ctx.sessionLog = new SessionLog();
  if (!ctx.schedule) ctx.schedule = new ScheduleStore();
  if (!ctx.watchlist) ctx.watchlist = new WatchList();
  if (!ctx.templates) ctx.templates = new TemplateStore();
  addonsMod.ensureAddonStores(ctx);
  return ctx;
}

/** Plain-text form of a booked session, for the page. */
function bookedRow(s, store) {
  const who = (p) => (p ? { id: p.id || null, name: p.name } : null);
  const rule = store && store.ruleOf ? store.ruleOf(s) : null;
  return {
    id: s.id,
    type: s.type,
    label: SESSION_TYPES[s.type].label,
    at: s.at,
    notice: s.notice,
    host: who(s.host),
    cohost: who(s.cohost),
    helpers: (s.helpers || []).map(who),
    helperSpots: s.helperSpots || 0,
    note: s.note || '',
    by: s.by || '',
    repeat: rule ? rule.every : null,
    ruleId: rule ? rule.id : null,
    announced: Boolean(s.announced),
    reminded: (s.reminded || []).length,
  };
}

const lowerFirst = (t) => t.charAt(0).toLowerCase() + t.slice(1);

/** A session that's running now (announced, not concluded). */
function runningRow(x) {
  const who = (p) => (p ? { id: p.id || null, name: p.name } : null);
  return {
    id: x.id,
    type: x.type,
    label: (SESSION_TYPES[x.type] || {}).label || x.type,
    host: who(x.host),
    cohost: who(x.cohost),
    helpers: (x.helpers || []).map(who),
    note: x.note || '',
    announcedAt: x.at,
    startsAt: x.startsAt || x.at,
    source: x.source || '',
  };
}

/** A repeating rule for the page. */
function ruleRow(r) {
  const day = new Date(r.first).toLocaleDateString('en-GB', { weekday: 'long' });
  return {
    id: r.id,
    type: r.type,
    label: SESSION_TYPES[r.type].label,
    every: r.every,
    text: r.every === 'daily' ? `Every day at ${timeOfDay(r.first)}` : `Every ${day} at ${timeOfDay(r.first)}`,
    time: timeOfDay(r.first),
    host: r.host ? r.host.name : null,
    helperSpots: r.helperSpots || 0,
    notice: r.notice,
    note: r.note || '',
    by: r.by || '',
  };
}
const SESSION_MS = 30 * 86_400_000; // stay logged in for 30 days on each device
const BY = 'Staff team';
const DEFAULT_BAN_MESSAGE = 'You have been banned from this experience by a moderator.';

// ---------------------------------------------------------------- actions

/** Records a dashboard action in /history (for Roblox users) and the log channel. */
async function logActionAs(ctx, client, user, { action, details, reason, color = COLORS.info, scope = 'Roblox group', by = BY, byId = 'dashboard' }) {
  if (user) {
    try {
      ctx.history.add(user.id, { action, details: details || '', reason: reason || '', name: user.name, moderatorId: byId, moderatorTag: by });
    } catch (err) {
      console.warn(`[dashboard] Couldn't save history: ${err.message}`);
    }
  }
  const target = user ? `${robloxName(user)}\nID ${user.id}` : details || '-';
  await postLog(client, ctx.config, buildLogEmbed({ action: `${scope}: ${action.toLowerCase()}`, target, by, details: user ? details : undefined, reason, color }));
}

/** Turns Discord formatting in bot messages into plain text for the page. */
const plain = (text) => String(text)
  .replace(/\[([^\]]+)\]\((?:https?:\/\/[^)]+)\)/g, '$1')
  .replace(/\*\*([^*]+)\*\*/g, '$1')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/(\S+) \((@[^)]+)\)/g, (m, a, b) => (a.replace(/^@/, '').toLowerCase() === b.slice(1).toLowerCase() ? b : m));

const str = (value, max = 300) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function requireText(value, what, max) {
  const text = str(value, max);
  if (!text) throw new UserError(`Type ${what} first.`);
  return text;
}

async function overview(ctx, account) {
  ensureStores(ctx);
  const [info, bot, game] = await Promise.all([
    ctx.roblox.getGroupInfo().catch(() => null),
    ctx.roblox.getBotStanding().catch(() => null),
    ctx.config.universeId ? ctx.roblox.getGame(ctx.config.universeId).catch(() => null) : null,
  ]);
  const recent = [];
  for (const [userId, list] of Object.entries(ctx.history.data)) {
    for (const e of list) recent.push({ userId, name: e.name || '', action: e.action, details: e.details || '', reason: e.reason || '', by: e.moderatorTag || '', at: e.at });
  }
  recent.sort((a, b) => b.at - a.at);
  return {
    group: info ? { name: info.name, memberCount: info.memberCount, shout: info.shout ? info.shout.body : '' } : null,
    bot,
    game: game ? { name: game.name, playing: game.playing, visits: game.visits, placeId: game.rootPlaceId } : null,
    gameCommands: Boolean(ctx.cloud && ctx.cloud.configured),
    gameUniverseIds: ctx.config.gameUniverseIds || [],
    moderators: ctx.moderators.list(),
    tempBans: Object.keys(ctx.tempBans.data).length,
    roles: ladder(await ctx.roblox.getRoles().catch(() => [])).map((r) => ({ id: r.id, name: r.name, rank: r.rank })),
    recent: recent.slice(0, 30),
    protectedRanks: ctx.config.protectedRanks,
    shutdownPresets: SHUTDOWN_PRESETS.map((p) => ({ key: p.key, label: p.label, text: p.text })),
    sessionTypes: Object.entries(SESSION_TYPES).map(([key, t]) => ({ key, label: t.label })),
    startsIn: STARTS_IN,
    hosting: { channel: Boolean(ctx.config.announcementChannelId), game: Boolean(ctx.cloud && ctx.cloud.configured && ctx.config.universeId), shiftPing: Boolean(ctx.config.shiftPingRoleId), trainingPing: Boolean(ctx.config.trainingPingRoleId) },
    countdowns: COUNTDOWNS,
    defaultCountdown: DEFAULT_COUNTDOWN,
    me: account ? { name: account.name, perms: account.perms, owner: Boolean(account.owner), viewOnly: Boolean(account.viewOnly), roblox: account.roblox ? account.roblox.name : '', robloxId: account.roblox ? Number(account.roblox.id) : null, robloxUnverified: account.robloxUnverified || '', discordRoblox: account.discordId && ctx.links && ctx.links.get(account.discordId) ? ctx.links.get(account.discordId).name : '', dmTitle: require('./dmTitle').savedTitle(account.name), menu: account.owner ? null : account.menu || null, welcome: !account.owner && account.welcome === true && !account.mustChange } : null,
    permissions: PERMISSIONS.map((p) => ({ key: p.key, label: p.label })),
    actionPermission: ACTION_PERMISSION,
    presets: PRESETS,
    templates: ctx.templates.list().map((t) => ({ id: t.id, name: t.name, title: t.title || '', text: t.text, by: t.by || '' })),
    booked: ctx.schedule.upcoming().slice(0, 20).map((b) => bookedRow(b, ctx.schedule)),
    reminderMinutes: REMINDER_MINUTES,
    running: ctx.sessionLog.running().map(runningRow),
    watchlist: ctx.watchlist.size,
    quizBlacklisted: Object.keys(blacklistStore(ctx).data || {}).length,
    noticeOptions: STARTS_IN,
  };
}

async function lookup(ctx, query) {
  const user = await findUser(ctx, requireText(query, 'a Roblox username', 40));
  const gameOn = Boolean(ctx.cloud && ctx.cloud.configured);
  ensureStores(ctx);
  const [role, groupBan, gameBan, headshot, bot, points, profile, avatar, pastNames, quiz, inGame] = await Promise.all([
    ctx.roblox.getMembership(user.id),
    ctx.roblox.getBan(user.id).catch(() => undefined),
    gameOn ? ctx.cloud.getRestriction(user.id).catch(() => undefined) : undefined,
    ctx.roblox.getHeadshot(user.id).catch(() => null),
    ctx.roblox.getBotStanding(),
    gameOn && ctx.config.universeId ? getPoints(ctx, ctx.config.universeId, user.id).catch(() => undefined) : undefined,
    Promise.resolve().then(() => ctx.roblox.getUserById(user.id)).catch(() => null),
    ctx.roblox.getAvatar ? ctx.roblox.getAvatar(user.id).catch(() => null) : null,
    ctx.roblox.getUsernameHistory ? ctx.roblox.getUsernameHistory(user.id).catch(() => []) : [],
    quizFor(ctx, user.id).catch((err) => ({ available: false, error: plain(err.message), blacklisted: null })),
    findInGame(ctx, user.id).catch(() => null),
  ]);
  const watch = ctx.watchlist.get(user.id);
  const created = profile && profile.created ? Date.parse(profile.created) : null;
  const temp = ctx.tempBans.get(user.id);
  return {
    user,
    headshot,
    role,
    botRank: bot.rank,
    groupBan: groupBan === undefined ? 'unknown' : groupBan ? (temp ? `temporary, lifts ${new Date(temp.until).toLocaleString('en-GB')}` : 'banned') : 'not banned',
    gameBan: gameBan === undefined ? (gameOn ? 'unknown' : 'game commands off') : gameBan.banned ? (gameBan.permanent ? 'banned permanently' : `banned until ${new Date(gameBan.expiresAt).toLocaleString('en-GB')}`) : 'not banned',
    strikes: ctx.strikes.list(user.id).length,
    strikeList: ctx.strikes.list(user.id).slice(-10).reverse().map((s) => ({ reason: s.reason || '', by: s.moderatorTag || '', at: s.at })),
    points: points === undefined ? (gameOn ? 'unknown' : 'game commands off') : points === null ? 0 : points,
    moderator: ctx.moderators.has(user.id),
    discordId: ctx.links.findByRoblox(user.id),
    history: ctx.history.list(user.id).slice(-15).reverse(),
    created,
    ageDays: created ? Math.floor((Date.now() - created) / 86_400_000) : null,
    description: profile && profile.description ? String(profile.description).slice(0, 500) : '',
    robloxBanned: Boolean(profile && profile.isBanned),
    avatar,
    pastNames: (pastNames || []).filter((n) => n.toLowerCase() !== user.name.toLowerCase()).slice(0, 10),
    tempBan: temp ? { until: temp.until } : null,
    quiz,
    watch: watch ? { reason: watch.reason || '', by: watch.by || '', at: watch.at || null } : null,
    notes: listNotes(ctx, user.id),
    inGame,
  };
}

const nameOf = (u) => (u && (u.username || u.name)) || 'Unknown';
const idOf = (u) => (u && (u.userId ?? u.id)) ?? null;

/** Lists for the "Lists" card. Every row is { id, name, text, at } plus row buttons. */
async function list(ctx, type, params) {
  if (type === 'joinrequests') {
    const { requests, more } = await ctx.roblox.listJoinRequests(25);
    return { more, rows: requests.map((r) => ({ id: r.id, name: r.name, text: 'Wants to join', at: r.created ? Date.parse(r.created) : null, buttons: ['acceptjoin', 'declinejoin'] })) };
  }
  if (type === 'groupbans') {
    const { bans, more } = await ctx.roblox.listBans(25);
    return {
      more,
      rows: bans.map((b) => {
        const id = idOf(b.user);
        const temp = id ? ctx.tempBans.get(id) : null;
        const by = b.actingUser && b.actingUser.user ? nameOf(b.actingUser.user) : '';
        return { id, name: nameOf(b.user), text: `${temp ? `Temporary, lifts ${new Date(temp.until).toLocaleString('en-GB')}` : 'Banned'}${by ? ` · by ${by}` : ''}`, at: b.created ? Date.parse(b.created) : null, buttons: ['groupunban'] };
      }),
    };
  }
  if (type === 'gamebans') {
    requireGame(ctx);
    const { bans, more } = await ctx.cloud.listActiveBans();
    bans.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    const shown = bans.slice(0, 50);
    const names = await ctx.roblox.getUsersByIds(shown.map((b) => b.userId)).catch(() => ({}));
    return {
      more: more || bans.length > shown.length,
      rows: shown.map((b) => ({
        id: b.userId,
        name: names[b.userId] ? names[b.userId].name : `ID ${b.userId}`,
        text: `${b.permanent ? 'Permanent' : `Lifts ${new Date(b.expiresAt).toLocaleString('en-GB')}`}${b.privateReason ? ` · ${String(b.privateReason).slice(0, 120)}` : ''}`,
        at: b.startedAt || null,
        buttons: ['gameunban'],
      })),
    };
  }
  if (type === 'rank') {
    const role = findRole(await ctx.roblox.getRoles(), `id:${str(params.get('roleId'), 20)}`);
    if (!role) throw new UserError('Pick a rank.');
    const { members, more } = await ctx.roblox.listRoleMembers(role.id);
    return { more, rows: members.map((m) => ({ id: idOf(m), name: nameOf(m), text: role.name, at: null, buttons: [] })) };
  }
  if (type === 'auditlog') {
    const actionType = str(params.get('actionType') || '', 40);
    const { entries, more } = await ctx.roblox.getAuditLog({ limit: 25, actionType: /^[A-Za-z]+$/.test(actionType) ? actionType : undefined });
    return {
      more,
      rows: entries.map((e) => {
        const actor = (e.actor && e.actor.user) || {};
        const d = e.description && typeof e.description === 'object' ? e.description : {};
        let text = String(e.actionType || 'Unknown action');
        if (d.TargetName) text += ` · ${d.TargetName}`;
        if (d.OldRoleSetName && d.NewRoleSetName) text += ` (${d.OldRoleSetName} → ${d.NewRoleSetName})`;
        return { id: idOf(actor), name: nameOf(actor), text, at: e.created ? Date.parse(e.created) : null, buttons: [] };
      }),
    };
  }
  if (type === 'modstats') {
    const since = Date.now() - 30 * 86_400_000;
    const byMod = new Map();
    const add = (entry, kind) => {
      if (!entry || !entry.moderatorId || entry.at < since) return;
      const m = byMod.get(entry.moderatorId) || { tag: entry.moderatorTag || 'unknown', total: 0, kinds: new Map() };
      m.total += 1;
      m.kinds.set(kind, (m.kinds.get(kind) || 0) + 1);
      byMod.set(entry.moderatorId, m);
    };
    for (const l of Object.values(ctx.history.data)) for (const e of l) add(e, e.action);
    for (const l of Object.values(ctx.warnings.data)) for (const e of l) add(e, 'Discord warning');
    const rows = [...byMod.values()].sort((a, b) => b.total - a.total).map((m) => ({
      id: null,
      name: m.tag,
      text: `${m.total} action${m.total === 1 ? '' : 's'} · ${[...m.kinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${n}`).join(', ')}`,
      at: null,
      buttons: [],
    }));
    return { more: false, rows };
  }
  throw new UserError('Unknown list.');
}

/** v52.2: "Discord isn't answering" is said as that, not as "that channel doesn't exist". */
function notNow(err) {
  if (require('./outbox').notAnswering(err)) throw Object.assign(new UserError("Discord isn't answering right now. Try again in a minute."), { later: true });
  return null;
}

/** A text channel in your Discord server, picked on the dashboard. */
async function textChannel(ctx, client, id) {
  const channelId = str(String(id ?? ''), 25);
  if (!/^\d{15,25}$/.test(channelId)) throw new UserError('Pick a channel.');
  const channel = client && client.channels ? await client.channels.fetch(channelId).catch(notNow) : null;
  if (!channel || !channel.guild || channel.guild.id !== ctx.config.serverId || typeof channel.send !== 'function') throw new UserError("That channel isn't in your Discord server.");
  return channel;
}

/** Runs one action. Returns a short message for the page. */
const can = (account, perm) => Boolean(account && Array.isArray(account.perms) && account.perms.includes(perm));

/** The words someone sent (messages, announcements, shouts, warnings, notes), for the owner's admin log. */
function sentWords(body) {
  const pick = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
  const title = pick(body.sentTitle, 200) || pick(body.title, 200);
  const words = pick(body.dmText, 1800) || pick(body.message, 1800) || pick(body.customText, 400);
  const note = pick(body.note, 300);
  if (!words && !note) return '';
  return [title && `**${title}**`, words, note && !words ? `Note: ${note}` : ''].filter(Boolean).join('\n');
}

async function runAction(ctx, client, body, account = { name: 'Owner', perms: PERMISSIONS.map((p) => p.key) }, { collect = null, keepLonger = false } = {}) {
  const action = str(body.action, 40);
  const reason = str(body.reason) || NO_REASON;
  const needed = ACTION_PERMISSION[action];
  if (!needed) throw new UserError('Unknown action.');
  if (!can(account, needed)) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
  // Who did it, as shown in the log channel, /history and /modstats. Never mentions the dashboard.
  const by = account.roblox ? account.roblox.name : account.name;
  const byId = `dashboard:${account.name.toLowerCase()}`;
  const logAction = (c, cl, user, opts) => logActionAs(c, cl, user, { ...opts, by, byId });
  // Lets this action be undone for a few minutes (see /api/undo).
  const undoable = (kind, data, label) => {
    const root = ctx.rootCtx || ctx;
    if (root.undo) root.undo.add(account.name, kind, data, label);
  };

  // v51: tells the player on Discord that they're banned. Bulk bans collects them instead, to send one message.
  const banNotice = require('./features/banNotice');
  const tellBanned = async (user, where, message = '') => {
    const ban = { user, by, reason, message, ...where };
    if (!collect) return banNotice.tell(ctx, client, ban);
    collect.push(ban);
    return '';
  };

  // Which game: one of ROBLOX_GAME_UNIVERSE_IDS, or empty for the main game.
  const pickGame = () => {
    const id = str(String(body.universeId ?? ''), 20);
    if (!id || id === 'main') return { id: ctx.config.universeId, label: 'every server' };
    if (id === 'all') return { id: 'all', label: 'every server in every game' };
    if (!(ctx.config.gameUniverseIds || []).map(String).includes(id)) throw new UserError('Pick one of your games.');
    return { id, label: `every server in game ${id}` };
  };
  ensureStores(ctx);
  // Who's hosting: someone else's Roblox username if typed, otherwise this account's Roblox name, otherwise its dashboard name.
  const hostFrom = async (input) => {
    const other = str(input, 40);
    if (other) {
      const u = await findUser(ctx, other);
      return { id: u.id, name: u.name, displayName: u.displayName };
    }
    return account.roblox ? { id: account.roblox.id, name: account.roblox.name } : account.name;
  };
  const hostLabel = (h) => (h && typeof h === 'object' ? h.name : String(h));
  const publishTo = async (payload, game) => {
    if (game.id !== 'all') return ctx.cloud.publish(payload, game.id);
    let got = 0;
    for (const id of ctx.config.gameUniverseIds || []) {
      try {
        await ctx.cloud.publish(payload, id);
        got += 1;
      } catch (err) {
        if (got) err.partly = true; // some games have it already
        throw err;
      }
    }
    return undefined;
  };

  // Actions with no player
  if (action === 'gameannounce') {
    requireGame(ctx);
    const text = requireText(body.message, 'an announcement', 200);
    const game = pickGame();
    await publishTo({ action: 'announce', text }, game);
    await logAction(ctx, client, null, { scope: 'Roblox game', action: 'Announcement', details: `${text} (${game.label})` });
    return `Announcement sent to ${game.label}.`;
  }
  if (action === 'shout') {
    const text = requireText(body.message, 'a shout', 255);
    await require('./groupShout').postShout(ctx, text);
    await logAction(ctx, client, null, { action: 'Shout posted', details: text });
    return 'Group shout posted.';
  }
  if (action === 'discordannounce') {
    const text = requireText(body.message, 'an announcement', 1800);
    const id = ctx.config.announcementChannelId;
    if (!id) throw new UserError(ctx.guildId ? 'Pick an announcement channel for this server first (Add-ons > Roles and channels).' : 'Set ANNOUNCEMENT_CHANNEL_ID in settings.txt first.');
    const channel = await client.channels.fetch(id).catch(notNow);
    if (!channel || typeof channel.send !== 'function') throw new UserError("I can't find or post in the ANNOUNCEMENT_CHANNEL_ID channel.");
    const e = new EmbedBuilder()
      .setColor(COLORS.info)
      .setTitle(str(body.title, 200) || 'Announcement')
      .setDescription(text)
      .setFooter({ text: `Posted by ${account.roblox ? account.roblox.name : account.name}` })
      .setTimestamp();
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
    await logAction(ctx, client, null, { scope: 'Discord', action: 'Announcement posted', details: text.slice(0, 900) });
    return 'Posted in the announcements channel.';
  }
  if (action === 'gameshutdown') {
    requireGame(ctx);
    const game = pickGame();
    // The message players see: one of the ready-made ones, or the moderator's own words (filtered in game).
    const presetKey = str(body.preset, 20) || 'restart';
    let text;
    let preset = true;
    if (presetKey === 'custom') {
      text = requireText(body.customText, 'a message for players', 200);
      preset = false;
    } else {
      const found = SHUTDOWN_PRESETS.find((p) => p.key === presetKey);
      if (!found) throw new UserError('Pick a message for players.');
      text = found.text;
    }
    const seconds = body.seconds === undefined ? DEFAULT_COUNTDOWN : Number(body.seconds);
    if (!COUNTDOWNS.includes(seconds)) throw new UserError('Pick a countdown.');
    await publishTo({ action: 'shutdown', text, preset, seconds }, game);
    await logAction(ctx, client, null, { scope: 'Roblox game', action: 'Servers restarted', details: `${game.label} · ${seconds}-second countdown · "${text}"`, reason, color: COLORS.danger });
    return `Restart sent to ${game.label}. Players see your message with a ${seconds}-second countdown, then the servers close and they can rejoin.`;
  }
  if (action === 'hostsession') {
    const hostArg = await hostFrom(body.host);
    const r = await hostSession(ctx, client, { type: str(body.type, 20), host: hostArg, startsIn: Number(body.startsIn ?? 0), note: str(body.note, 150), by, source: 'dashboard' });
    const host = r.host.name;
    const where = [r.game === 'sent' ? 'in the game' : null, r.discord ? `in #${r.discord.channel}` : null].filter(Boolean).join(' and ');
    await logAction(ctx, client, null, { scope: 'Session', action: `${r.label} hosted`, details: `Host: ${host}${r.startsAt ? ` · starts ${new Date(r.startsAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ' · starting now'}${body.note ? ` · ${str(body.note, 150)}` : ''}`, color: COLORS.info });
    return `${r.label} hosted by ${host}: announced ${where}.${r.problems.length ? ` Problems: ${r.problems.join(' ')}` : ''}`;
  }
  if (action === 'discordpost') {
    const channel = await textChannel(ctx, client, body.channelId);
    const text = requireText(body.message, 'an announcement', 1800);
    const e = new EmbedBuilder()
      .setColor(COLORS.info)
      .setTitle(str(body.title, 200) || 'Announcement')
      .setDescription(text)
      .setFooter({ text: `Posted by ${account.roblox ? account.roblox.name : account.name}` })
      .setTimestamp();
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
    await logAction(ctx, client, null, { scope: 'Discord', action: 'Announcement posted', details: `#${channel.name}: ${text.slice(0, 850)}` });
    return `Posted in #${channel.name}.`;
  }
  if (action === 'lockchannel' || action === 'unlockchannel') {
    const channel = await textChannel(ctx, client, body.channelId);
    await channel.permissionOverwrites.edit(channel.guild.roles.everyone, { SendMessages: action === 'lockchannel' ? false : null }, { reason: `${by}: ${reason}` });
    await logAction(ctx, client, null, { scope: 'Discord', action: action === 'lockchannel' ? 'Channel locked' : 'Channel unlocked', details: `#${channel.name}`, reason, color: action === 'lockchannel' ? COLORS.warn : COLORS.ok });
    return action === 'lockchannel' ? `#${channel.name} is locked. Members can't send messages there.` : `#${channel.name} is unlocked.`;
  }
  if (action === 'slowmode') {
    const channel = await textChannel(ctx, client, body.channelId);
    const seconds = Number(body.seconds);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 21600) throw new UserError('Pick a slowmode time.');
    await channel.setRateLimitPerUser(seconds, `${by}: slowmode`);
    await logAction(ctx, client, null, { scope: 'Discord', action: 'Slowmode changed', details: `#${channel.name}: ${seconds ? `${seconds} seconds` : 'off'}` });
    return seconds ? `Slowmode in #${channel.name}: one message every ${seconds} seconds.` : `Slowmode is off in #${channel.name}.`;
  }
  if (action === 'acceptalljoin' || action === 'declinealljoin') {
    const { requests } = await ctx.roblox.listJoinRequests(50);
    if (!requests.length) throw new UserError('There are no join requests waiting.');
    let done = 0;
    const problems = [];
    for (const r of requests) {
      try {
        if (action === 'acceptalljoin') await ctx.roblox.acceptJoinRequest(r.id);
        else await ctx.roblox.declineJoinRequest(r.id);
        done += 1;
      } catch (err) {
        problems.push(`@${r.name}: ${err.message}`);
      }
    }
    await logAction(ctx, client, null, { action: action === 'acceptalljoin' ? 'Accepted all join requests' : 'Declined all join requests', details: `${done} of ${requests.length}`, color: action === 'acceptalljoin' ? COLORS.ok : COLORS.warn });
    return `${action === 'acceptalljoin' ? 'Accepted' : 'Declined'} ${done} of ${requests.length} join requests.${problems.length ? ` Problems: ${problems.slice(0, 5).join('; ')}` : ''}`;
  }
  if (action === 'bulkban' || action === 'bulkunban') return require('./big/bulkBan').runAll({ ctx, client, runAction, account }, body);
  if (action === 'bulkrank') {
    if (!can(account, 'ranks')) throw new UserError("Your dashboard account doesn't have permission to change ranks.");
    const names = [...new Set(String(body.users || '').split(/[\s,;]+/).map((x) => x.trim().replace(/^@/, '')).filter(Boolean))];
    if (!names.length) throw new UserError('Type at least one username.');
    if (names.length > 25) throw new UserError('Up to 25 players at a time.');
    const newRole = findRole(await ctx.roblox.getRoles(), `id:${str(String(body.roleId ?? ''), 20)}`);
    if (!newRole) throw new UserError('Pick a rank.');
    const ok = [];
    const problems = [];
    for (const n of names) {
      try {
        const target = await loadTarget(ctx, n);
        requireMember(target);
        assertManageable(ctx, target);
        if (target.role.id === newRole.id) throw new UserError(`already ${newRole.name}`);
        assertAssignable(ctx, target, newRole);
        await ctx.roblox.setRole(target.user.id, newRole.id);
        await logAction(ctx, client, target.user, { action: 'Rank changed', details: `${target.role.name} (${target.role.rank}) → ${newRole.name} (${newRole.rank}) · bulk`, reason, color: COLORS.ok });
        ok.push(`@${target.user.name}`);
      } catch (err) {
        problems.push(`${n}: ${plain(err.message)}`);
      }
    }
    return `${ok.length} of ${names.length} set to ${newRole.name}.${problems.length ? ` Not changed: ${problems.join('; ')}` : ''}`;
  }
  if (action === 'endsession') {
    const hostArg = await hostFrom(body.host);
    const r = await endSession(ctx, client, { type: str(body.type, 20), host: hostArg, by, note: str(body.note, 150) });
    const where = [r.game === 'sent' ? 'in the game' : null, r.discord ? `in #${r.discord.channel}` : null].filter(Boolean).join(' and ');
    await logAction(ctx, client, null, { scope: 'Session', action: `${r.label} concluded`, details: `Host: ${hostLabel(hostArg)}${r.lasted ? ` · lasted ${r.lasted}` : ''}`, color: COLORS.neutral });
    return `${r.label} concluded: announced ${where}.${r.lasted ? ` It lasted ${r.lasted}.` : ''}${r.problems.length ? ` Problems: ${r.problems.join(' ')}` : ''}`;
  }
  if (action === 'schedulesession') {
    const open = body.open === true;
    const hostArg = open ? null : await hostFrom(body.host);
    const times = Array.isArray(body.times) ? body.times.slice(0, 20) : [body.at];
    const repeat = body.repeat === true ? 'weekly' : str(body.repeat, 10) || null;
    const type = str(body.type, 20);
    const { slots, rules } = ctx.schedule.addMany({ times, type, notice: Number(body.notice ?? 0), host: hostArg, open, helperSpots: Number(body.helperSpots ?? 0), note: str(body.note, 150), by: account.name, repeat });
    const label = SESSION_TYPES[type].label;
    const notice = Number(body.notice ?? 0);
    const spots = Number(body.helperSpots ?? 0);
    const hostText = open ? 'open for staff to claim' : `hosted by ${hostLabel(hostArg)}`;
    const extras = `${spots ? ` · ${spots} helper spots` : ''}${body.note ? ` · ${str(body.note, 150)}` : ''}`;
    if (rules.length) {
      const what = rules.map((r) => lowerFirst(ruleRow(r).text)).join(', ');
      await logAction(ctx, client, null, { scope: 'Session', action: `Repeating ${label.toLowerCase()} booked`, details: `${what} · ${hostText}${extras} · ${slots.length} slots made`, color: COLORS.info });
      return `${label} booked ${what}, ${hostText}. ${slots.length} slot${slots.length === 1 ? ' is' : 's are'} ready to claim now, and more are added each day. The bot announces each one ${notice ? `${notice} minutes before it starts` : 'when it starts'}. Keep the bot running.`;
    }
    const list = slots.map((m) => shortWhen(m.at)).join(', ');
    await logAction(ctx, client, null, { scope: 'Session', action: slots.length === 1 ? `${label} booked` : `${slots.length} ${label.toLowerCase()}s booked`, details: `${list} · ${hostText}${extras}`, color: COLORS.info });
    const one = slots.length === 1 ? 'it' : 'each one';
    return `${slots.length === 1 ? `${label} booked for ${list}` : `${slots.length} ${label.toLowerCase()}s booked: ${list}`}, ${hostText}. The bot announces it ${notice ? `${notice} minutes before ${one} starts` : `when ${one} starts`}. Keep the bot running.`;
  }
  if (action === 'stoprepeat') {
    const r = ctx.schedule.stopRule(str(body.id, 20));
    if (!r) throw new UserError('That has already stopped repeating.');
    const row = ruleRow(r.rule);
    await logAction(ctx, client, null, { scope: 'Session', action: `Repeating ${row.label.toLowerCase()} stopped`, details: `${row.text} · ${r.removed.length} upcoming slots removed`, color: COLORS.warn });
    return `${row.label} ${lowerFirst(row.text)} won't repeat any more. ${r.removed.length} upcoming slot${r.removed.length === 1 ? ' was' : 's were'} removed.`;
  }
  if (action === 'claimslot' || action === 'unclaimslot') {
    if (!account.roblox) throw new UserError('Add your Roblox username in My account first, so the announcement shows your name and avatar.');
    // Their Discord account, for the reminder ping: from their Discord invite, or their /verify link.
    const discordId = account.discordId || (ctx.links ? ctx.links.findByRoblox(account.roblox.id) : null);
    const me = { id: account.roblox.id, name: account.roblox.name, via: account.name, discordId };
    if (action === 'claimslot') {
      const role = str(body.role, 10);
      if (role === 'host') require('./features/staff').checkCanHost(ctx, me);
      const slot = ctx.schedule.claim(str(body.id, 20), role, me);
      const label = SESSION_TYPES[slot.type].label;
      await logAction(ctx, client, null, { scope: 'Session', action: `${ROLES[role]} spot claimed`, details: `${label}, ${shortWhen(slot.at)} · ${me.name} · ${teamLine(slot)}`, color: COLORS.ok });
      const ping = discordId ? ` You'll get a Discord reminder ${REMINDER_MINUTES} minutes before it starts.` : ` To get a reminder ping ${REMINDER_MINUTES} minutes before, link your Discord account: type /verify ${me.name} in the Discord server.`;
      return `You're the ${ROLES[role].toLowerCase()} for the ${label.toLowerCase()} on ${shortWhen(slot.at)}.${ping}`;
    }
    const { slot, role } = ctx.schedule.unclaim(str(body.id, 20), me);
    const label = SESSION_TYPES[slot.type].label;
    await logAction(ctx, client, null, { scope: 'Session', action: `${ROLES[role]} spot unclaimed`, details: `${label}, ${shortWhen(slot.at)} · ${me.name} · ${teamLine(slot)}`, color: COLORS.warn });
    return `You're no longer the ${ROLES[role].toLowerCase()} for the ${label.toLowerCase()} on ${shortWhen(slot.at)}.${role === 'host' ? ' The host spot is open for someone else to claim.' : ''}`;
  }
  if (action === 'removeclaim') {
    if (!can(account, 'accounts')) throw new UserError('Only admins (people who manage staff accounts) can take someone else off a slot.');
    const id = str(String(body.personId ?? ''), 20);
    const name = str(body.personName, 40);
    const { slot, role } = ctx.schedule.unclaim(str(body.id, 20), { id: /^\d+$/.test(id) ? Number(id) : null, name });
    const label = SESSION_TYPES[slot.type].label;
    await logAction(ctx, client, null, { scope: 'Session', action: `Removed from a ${label.toLowerCase()} slot`, details: `${name || id} (${ROLES[role].toLowerCase()}), ${shortWhen(slot.at)}`, reason, color: COLORS.warn });
    return `${name || 'They'} ${name ? 'is' : 'are'} no longer the ${ROLES[role].toLowerCase()} for the ${label.toLowerCase()} on ${shortWhen(slot.at)}.`;
  }
  if (action === 'cancelsession') {
    const gone = ctx.schedule.remove(str(body.id, 20));
    if (!gone) throw new UserError('That session has already been announced or cancelled.');
    const label = SESSION_TYPES[gone.type].label;
    await logAction(ctx, client, null, { scope: 'Session', action: `Booked ${label.toLowerCase()} cancelled`, details: `${new Date(gone.at).toLocaleString('en-GB')} · ${teamLine(gone)}`, color: COLORS.warn });
    return `The ${label.toLowerCase()} on ${new Date(gone.at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} is cancelled. Nothing will be announced.`;
  }
  if (action === 'savetemplate') {
    const { template, updated } = ctx.templates.add({ name: body.name, title: body.title, text: body.message, by: account.name });
    return updated ? `Saved message "${template.name}" updated.` : `Message saved as "${template.name}". Pick it from Saved messages any time.`;
  }
  if (action === 'deletetemplate') {
    const gone = ctx.templates.remove(str(body.id, 20));
    if (!gone) throw new UserError('That saved message has already been deleted.');
    return `Saved message "${gone.name}" deleted.`;
  }
  if (action === 'quizresync') {
    requireGame(ctx);
    const results = await syncBlacklist(ctx);
    if (!results.length) throw new UserError('No games are set up. Add ROBLOX_UNIVERSE_ID (and ROBLOX_GAME_UNIVERSE_IDS) to settings.txt.');
    return `Quiz blacklist copied: ${results.map((r) => `game ${r.universeId} ${r.ok ? 'updated' : `failed (${r.error})`}`).join(', ')}.`;
  }
  if (action === 'quizclearranked') {
    requireGame(ctx);
    const page = await quizPage(ctx);
    const done = page.pending.filter((p) => p.done);
    if (!done.length) throw new UserError('Nobody on the list has their rank yet.');
    const byGame = new Map();
    for (const p of done) byGame.set(p.universeId, [...(byGame.get(p.universeId) || []), p.id]);
    for (const [universeId, ids] of byGame) await removePending(ctx, universeId, ids);
    return `Removed ${done.length} player${done.length === 1 ? '' : 's'} who already have their rank.`;
  }
  if (action === 'loadecide') {
    const item = await loaMod.decide(ctx, client, str(body.id, 20), body.approve === true, by);
    return `Leave for ${item.name} ${item.status}. ${item.dmNote}`;
  }
  if (action === 'loaend') {
    const item = await loaMod.endLeave(ctx, client, str(body.id, 20), by);
    return `Leave for ${item.name} ${item.status === 'cancelled' ? 'cancelled' : 'ended'}.`;
  }
  if (action === 'appdecide') {
    const item = await appsMod.decide(ctx, client, str(body.id, 20), body.accept === true, by, str(body.note, 300));
    return `Application from ${item.robloxName || item.discordTag} ${item.status}. ${item.dmNote}`;
  }
  if (action === 'ticketclose') {
    const item = ctx.tickets.get(str(body.id, 10));
    if (!item) throw new UserError('That ticket no longer exists.');
    await ticketsMod.close(ctx, client, item, by);
    return `Ticket ${item.id} closed. A copy of the chat was saved and the channel will be deleted.`;
  }
  if (action === 'addonrun') {
    const what = str(body.what, 20);
    if (what === 'rolesync') {
      if (!ctx.addons.enabled('rolesync')) throw new UserError('Turn the role sync add-on on first.');
      const r = await require('./addons/roleSync').syncBatch(ctx, client, { all: true });
      return `Checked ${r.checked} verified member${r.checked === 1 ? '' : 's'}, updated ${r.changed}.${r.problems.length ? ` Problems: ${r.problems.join('; ')}.` : ''}`;
    }
    if (what === 'createroles') {
      const r = await require('./addons/roleSync').createMissingRoles(ctx, client, by);
      if (r.created.length) await logAction(ctx, client, null, { scope: 'Discord', action: 'Roles made for Roblox ranks', details: r.created.join(', ').slice(0, 1000), color: COLORS.info });
      const made = r.created.length ? `Made ${r.created.length} role${r.created.length === 1 ? '' : 's'}: ${r.created.join(', ')}.` : 'Every rank already has a Discord role, so nothing was made.';
      const kept = r.skipped.length ? ` Already had a role: ${r.skipped.join(', ')}.` : '';
      const left = r.left.length ? ` Left out: ${r.left.join(', ')}.` : '';
      const next = r.created.length ? (ctx.addons.enabled('rolesync') ? ' Press "Sync everyone now" to give them out.' : ' Turn the add-on on to start giving them out.') : '';
      return `${made}${kept}${left}${next}`;
    }
    if (what === 'highlights') {
      const s = ctx.addons.settings('highlights');
      if (!s.channelId) throw new UserError('Pick a channel for the weekly highlights first.');
      const sent = await require('./addons/highlights').checkWeekly(ctx, client, Date.now(), { force: true });
      if (!sent) throw new UserError("Couldn't post in that channel. Check the bot can see it and send messages there.");
      return 'Highlights posted in your highlights channel.';
    }
    if (what === 'backups') {
      const bk = require('./addons/backups');
      const bs = ctx.addons.settings('backups');
      const made = bk.backupNow({ keep: bs.keep, force: true });
      if (!made) return 'There was nothing to back up yet.';
      const copies = bk.copyOffsite(made, bs);
      const bad = copies.filter((c) => !c.ok);
      const text = `Backed up the data folder to backups/${path.basename(made)}${copies.filter((c) => c.ok).map((c) => `, and copied it to ${c.where}`).join('')}.`;
      if (bad.length) throw new UserError(`${text} Couldn't copy to ${bad.map((c) => `${c.where} (${c.error})`).join(' or ')}.`);
      return text;
    }
    if (what === 'joinscreen') {
      if (!ctx.addons.enabled('joinscreen')) throw new UserError('Switch Join request screening on first.');
      const r = await require('./addons/joinScreen').screenJoins(ctx, client);
      return `Checked the join requests: ${r.accepted.length} accepted, ${r.declined.length} declined, ${r.flagged.length} left for staff.`;
    }
    if (what === 'gamewatch') {
      const G = require('./addons/gamewatch');
      const r = await G.runGameChecks(ctx);
      if (r.off || r.problems.length || r.unknown.length) throw new UserError(G.summary(r)); // shows in red
      return G.summary(r);
    }
    if (what === 'health') {
      const r = await require('./addons/health').runChecks(ctx);
      const word = (v) => (v === null ? 'not set up' : v ? 'working' : 'NOT working');
      const text = `Roblox login: ${word(r.cookie)}. API key: ${word(r.apikey)}. API key group access (rank changes and join requests): ${r.groupkey === null ? 'no key' : r.groupkey ? 'working' : 'not given (the cookie is used)'}.${r.errors.cookie ? ` ${plain(r.errors.cookie)}` : ''}${r.errors.apikey ? ` ${plain(r.errors.apikey)}` : ''}`;
      if (r.cookie === false || r.apikey === false) throw new UserError(text); // shows in red
      return text;
    }
    throw new UserError('Unknown add-on action.');
  }
  if (action === 'resyncmods') {
    requireGame(ctx);
    const results = await syncModerators(ctx);
    return results.map((r) => `Game ${r.universeId}: ${r.ok ? 'updated' : r.error}`).join(' · ') || 'No games set up.';
  }

  // Everything else acts on a Roblox user
  const input = requireText(body.user, 'a Roblox username', 40);

  if (action === 'promote' || action === 'demote' || action === 'setrank') {
    const target = await loadTarget(ctx, input);
    requireMember(target);
    assertManageable(ctx, target);
    const roles = await ctx.roblox.getRoles();
    let newRole;
    if (action === 'promote') newRole = nextRole(roles, target.role.rank);
    else if (action === 'demote') newRole = prevRole(roles, target.role.rank);
    else newRole = findRole(roles, `id:${str(body.roleId, 20)}`);
    if (!newRole) throw new UserError(action === 'setrank' ? 'Pick a rank.' : `There is no rank ${action === 'promote' ? 'above' : 'below'} ${target.role.name}.`);
    if (newRole.id === target.role.id) throw new UserError(`They are already ${target.role.name}.`);
    assertAssignable(ctx, target, newRole);
    const change = `${target.role.name} (${target.role.rank}) → ${newRole.name} (${newRole.rank})`;
    await ctx.roblox.setRole(target.user.id, newRole.id);
    undoable('rank', { userId: target.user.id, name: target.user.name, roleId: target.role.id, roleName: target.role.name, toRoleId: newRole.id }, `rank change for @${target.user.name}`);
    await logAction(ctx, client, target.user, { action: action === 'promote' ? 'Promoted' : action === 'demote' ? 'Demoted' : 'Rank changed', details: change, reason, color: COLORS.ok });
    return `@${target.user.name}: ${change}`;
  }

  if (action === 'groupkick') {
    const target = await loadTarget(ctx, input);
    requireMember(target);
    assertManageable(ctx, target);
    await ctx.roblox.exile(target.user.id);
    await logAction(ctx, client, target.user, { action: 'Kicked', details: `Was ${target.role.name} (rank ${target.role.rank})`, reason, color: COLORS.warn });
    return `@${target.user.name} was kicked from the group.`;
  }
  if (action === 'groupban') {
    const target = await loadTarget(ctx, input);
    assertManageable(ctx, target);
    banNotice.hold(target.user.id);
    try {
      await ctx.roblox.ban(target.user.id);
    } catch (err) {
      if (!(ctx.tempBans.get(target.user.id) && err.status === 400)) throw err;
    }
    ctx.tempBans.remove(target.user.id);
    undoable('groupban', { userId: target.user.id, name: target.user.name }, `group ban for @${target.user.name}`);
    const told = await tellBanned(target.user, { group: { until: null } });
    await logAction(ctx, client, target.user, { action: 'Banned', reason, color: COLORS.danger });
    return `@${target.user.name} was banned from the group.${told}`;
  }
  if (action === 'grouptempban') {
    const hours = Number(body.tempHours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 8760) throw new UserError('Pick a ban length.');
    const target = await loadTarget(ctx, input);
    assertManageable(ctx, target);
    let wasBanned = '';
    banNotice.hold(target.user.id);
    try {
      await ctx.roblox.ban(target.user.id);
    } catch (err) {
      const existing = err.status === 400 ? await ctx.roblox.getBan(target.user.id).catch(() => null) : null;
      if (!existing) throw err;
      // v52.1: Bulk bans never make someone's ban shorter
      const now = ctx.tempBans.get(target.user.id);
      if (keepLonger && (!now || now.until > Date.now() + hours * 3_600_000)) throw new UserError(`@${target.user.name} is already banned from the group ${now ? `until ${new Date(now.until).toLocaleString('en-GB')}` : 'permanently'}, so that ban was left as it is.`);
      wasBanned = now ? ' (They were already banned for a set time. The ban now has this end time.)' : ' (They were already banned permanently. The ban now has this end time.)';
    }
    const until = Date.now() + hours * 3_600_000;
    ctx.tempBans.set(target.user.id, { until, name: target.user.name, displayName: target.user.displayName, moderatorId: byId, moderatorTag: by, reason });
    undoable('groupban', { userId: target.user.id, name: target.user.name }, `temp ban for @${target.user.name}`);
    const lifts = new Date(until).toLocaleString('en-GB');
    const told = await tellBanned(target.user, { group: { until } });
    await logAction(ctx, client, target.user, { action: 'Temporarily banned', details: `${hours} hours, lifts ${lifts}${target.role ? ` · was ${target.role.name} (rank ${target.role.rank})` : ''}`, reason, color: COLORS.danger });
    return `@${target.user.name} is banned from the group until ${lifts}.${wasBanned}${told}`;
  }
  if (action === 'acceptjoin' || action === 'declinejoin') {
    const user = await findUser(ctx, input);
    if (action === 'acceptjoin') await ctx.roblox.acceptJoinRequest(user.id);
    else await ctx.roblox.declineJoinRequest(user.id);
    await logAction(ctx, client, user, { action: action === 'acceptjoin' ? 'Join request accepted' : 'Join request declined', color: action === 'acceptjoin' ? COLORS.ok : COLORS.warn });
    return action === 'acceptjoin' ? `@${user.name} is now in the group.` : `@${user.name}'s join request was declined.`;
  }
  if (action === 'clearstrikes') {
    const user = await findUser(ctx, input);
    const removed = ctx.strikes.clear(user.id);
    if (!removed) throw new UserError(`@${user.name} has no strikes to clear.`);
    await logAction(ctx, client, user, { action: 'Strikes cleared', details: `${removed} strike${removed === 1 ? '' : 's'} removed`, reason, color: COLORS.ok });
    return `Cleared ${removed} strike${removed === 1 ? '' : 's'} from @${user.name}.`;
  }
  if (action === 'dm') {
    const user = await findUser(ctx, input);
    const text = requireText(body.dmText, 'the message', 1800);
    const discordId = ctx.links.findByRoblox(user.id);
    if (!discordId) throw new UserError(`@${user.name} hasn't linked a Discord account with /verify, so the bot doesn't know who to message.`);
    const discordUser = await client.users.fetch(discordId).catch(() => null);
    const dmTitle = require('./dmTitle');
    const template = typeof body.dmTitle === 'string' ? body.dmTitle : dmTitle.savedTitle(account.name);
    const from = dmTitle.forAccount(ctx, account, template, user.name); // v52.3: says who sent it. The owner's just has the message.
    body.sentTitle = from.plain; // for the admin log
    const delivered = await sendDm(discordUser, { title: from.title, description: text, footer: from.footer, color: COLORS.info, timestamp: false });
    if (delivered && typeof body.dmTitle === 'string') dmTitle.saveTitle(account.name, body.dmTitle, { owner: Boolean(account.owner) }); // remembered for next time
    if (!delivered) throw new UserError(`The message couldn't be delivered. @${user.name} has direct messages switched off, or has left the server.`);
    await logAction(ctx, client, user, { scope: 'Discord', action: 'Direct message sent', details: `${from.plain ? `${from.plain}\n` : ''}${text}`.slice(0, 900), color: COLORS.info });
    return `Direct message sent to @${user.name}'s Discord account.`;
  }
  if (action === 'unlink') {
    const user = await findUser(ctx, input);
    const discordId = ctx.links.findByRoblox(user.id);
    if (!discordId) throw new UserError(`@${user.name} has no linked Discord account.`);
    ctx.links.remove(discordId);
    await logAction(ctx, client, user, { scope: 'Discord', action: 'Accounts unlinked', details: `Discord ID ${discordId}`, reason, color: COLORS.neutral });
    return `@${user.name} is no longer linked to a Discord account.`;
  }
  if (action === 'groupunban') {
    const user = await findUser(ctx, input);
    await ctx.roblox.unban(user.id);
    ctx.tempBans.remove(user.id);
    await logAction(ctx, client, user, { action: 'Unbanned', reason, color: COLORS.ok });
    return `@${user.name} can join the group again.`;
  }
  if (action === 'strike') {
    const user = await findUser(ctx, input);
    const why = requireText(body.reason, 'a reason for the strike', 300);
    const struckAt = Date.now();
    const total = ctx.strikes.add(user.id, { reason: why, name: user.name, moderatorId: byId, moderatorTag: by });
    undoable('strike', { userId: user.id, name: user.name, at: struckAt, byId }, `strike for @${user.name}`);
    await logAction(ctx, client, user, { action: 'Strike given', details: `Strike #${total}`, reason: why, color: COLORS.warn });
    const step = require('./staffplus/mod').nextStep(ctx, total); // moderation helpers add-on
    return `@${user.name} now has ${total} strike${total === 1 ? '' : 's'}.${step ? ` Suggested next step: ${step}` : ''}`;
  }
  if (action === 'note') {
    const user = await findUser(ctx, input);
    const note = requireText(body.reason, 'the note', 500);
    await logAction(ctx, client, user, { action: 'Staff note', reason: note, color: COLORS.neutral });
    return 'Note saved.';
  }
  if (action === 'removenote') {
    const user = await findUser(ctx, input);
    const gone = removeNote(ctx, user.id, body.at);
    if (!gone) throw new UserError('That note has already been removed.');
    await postLog(client, ctx.config, buildLogEmbed({ action: 'Roblox group: staff note removed', target: `${robloxName(user)}\nID ${user.id}`, by, details: `Note by ${gone.by}: ${gone.text}`.slice(0, 1000), color: COLORS.warn }));
    return `Note removed from @${user.name}.`;
  }

  if (action === 'watch') {
    const user = await findUser(ctx, input);
    const why = requireText(body.reason, 'why you are watching them', 300);
    const already = ctx.watchlist.has(user.id);
    ctx.watchlist.add(user.id, { name: user.name, reason: why, by: account.name });
    await logAction(ctx, client, user, { action: already ? 'Watchlist reason changed' : 'Added to the watchlist', reason: why, color: COLORS.warn });
    return already ? `Updated the watchlist reason for @${user.name}.` : `@${user.name} is on the watchlist.`;
  }
  if (action === 'unwatch') {
    const user = await findUser(ctx, input);
    if (!ctx.watchlist.remove(user.id)) throw new UserError(`@${user.name} isn't on the watchlist.`);
    await logAction(ctx, client, user, { action: 'Removed from the watchlist', reason, color: COLORS.ok });
    return `@${user.name} is off the watchlist.`;
  }

  // Quiz Centre
  if (action === 'quizblacklist' || action === 'quizunblacklist') {
    requireGame(ctx);
    const user = await findUser(ctx, input);
    const list = blacklistStore(ctx);
    if (action === 'quizblacklist') {
      if (list.has(user.id)) throw new UserError(`@${user.name} is already blacklisted from the quiz.`);
      list.add(user.id, { name: user.name, reason: str(body.reason) || '', by });
    } else if (!list.remove(user.id)) {
      throw new UserError(`@${user.name} isn't blacklisted from the quiz.`);
    }
    const results = await syncBlacklist(ctx);
    const ok = results.filter((r) => r.ok).length;
    await logAction(ctx, client, user, { scope: 'Quiz Centre', action: action === 'quizblacklist' ? 'Blacklisted from the quiz' : 'Removed from the quiz blacklist', details: `${ok}/${results.length} games updated`, reason, color: action === 'quizblacklist' ? COLORS.warn : COLORS.ok });
    const failed = results.filter((r) => !r.ok).map((r) => `game ${r.universeId}: ${r.error}`);
    return `${action === 'quizblacklist' ? `@${user.name} can't take the quiz now. If they're in the Quiz Centre, they're removed within seconds` : `@${user.name} can take the quiz again`} (${ok}/${results.length} games updated).${failed.length ? ` Problems: ${failed.join('; ')}` : ''}`;
  }
  if (action === 'quizretake') {
    requireGame(ctx);
    const user = await findUser(ctx, input);
    await clearCooldown(ctx, user.id);
    await logAction(ctx, client, user, { scope: 'Quiz Centre', action: 'Quiz wait cleared', details: 'Can retake the quiz now', reason, color: COLORS.ok });
    return `@${user.name} can retake the quiz now. If they're in the Quiz Centre, they need to rejoin.`;
  }
  if (action === 'quizpromote') {
    requireGame(ctx);
    const target = await loadTarget(ctx, input);
    requireMember(target);
    const { people } = await readPending(ctx);
    const entry = people.find((p) => String(p.userId) === String(target.user.id));
    if (!entry) throw new UserError(`@${target.user.name} isn't waiting for a Quiz Centre promotion.`);
    const rankNumber = Number(entry.targetRank) || 0;
    const newRole = (await ctx.roblox.getRoles()).find((r) => Number(r.rank) === rankNumber);
    if (!newRole) throw new UserError(`The quiz rank (rank ${rankNumber || 'unknown'}) isn't in your group any more. Use Set rank instead.`);
    if (target.role.rank >= newRole.rank) {
      await removePending(ctx, entry.universeId, [target.user.id]);
      return `@${target.user.name} is already ${target.role.name}, so they're off the waiting list now.`;
    }
    assertManageable(ctx, target);
    assertAssignable(ctx, target, newRole);
    const change = `${target.role.name} (${target.role.rank}) → ${newRole.name} (${newRole.rank})`;
    await ctx.roblox.setRole(target.user.id, newRole.id);
    await removePending(ctx, entry.universeId, [target.user.id]).catch(() => {});
    await logAction(ctx, client, target.user, { scope: 'Quiz Centre', action: 'Promoted after passing the quiz', details: change, reason, color: COLORS.ok });
    return `@${target.user.name}: ${change}`;
  }

  // Game actions
  if (action === 'gameban' || action === 'gamekick' || action === 'gamewarn') {
    requireGame(ctx);
    const target = await loadTarget(ctx, input);
    assertManageable(ctx, target);
    const { user } = target;
    if (action === 'gameban') {
      const hours = Number(body.hours);
      if (!Number.isInteger(hours) || hours < 0 || hours > 8760) throw new UserError('Pick a ban length.');
      const shown = str(body.message) || DEFAULT_BAN_MESSAGE;
      if (keepLonger && hours > 0) {
        const now = await ctx.cloud.getRestriction(user.id);
        if (now && now.banned && (now.permanent || now.expiresAt > Date.now() + hours * 3_600_000)) throw new UserError(`@${user.name} is already banned from the game ${now.permanent ? 'permanently' : `until ${new Date(now.expiresAt).toLocaleString('en-GB')}`}, so that ban was left as it is.`);
      }
      const ban = await ctx.cloud.setRestriction(user.id, {
        active: true,
        durationSeconds: hours === 0 ? null : hours * 3600,
        privateReason: reason,
        displayReason: shown,
        excludeAltAccounts: body.banAlts === false, // v50: approved Discord /gameban can say "not alts"
      });
      undoable('gameban', { userId: user.id, name: user.name }, `game ban for @${user.name}`);
      await logAction(ctx, client, user, { scope: 'Roblox game', action: 'Banned from the game', details: hours === 0 ? 'Permanent' : `${hours} hours`, reason, color: COLORS.danger });
      const told = await tellBanned(user, { game: { until: ban.permanent ? null : ban.expiresAt } }, str(body.message, 200));
      return `${ban.permanent ? `@${user.name} is banned from the game permanently.` : `@${user.name} is banned from the game until ${new Date(ban.expiresAt).toLocaleString('en-GB')}.`}${told}`;
    }
    if (action === 'gamekick') {
      await ctx.cloud.publish({ action: 'kick', userId: Number(user.id), text: str(body.reason, 200) });
      await logAction(ctx, client, user, { scope: 'Roblox game', action: 'Kicked from the game', reason, color: COLORS.warn });
      return `Kick sent. If @${user.name} is playing, they are removed within seconds.`;
    }
    const text = requireText(body.message, 'the warning', 200);
    await ctx.cloud.publish({ action: 'warn', userId: Number(user.id), text });
    await logAction(ctx, client, user, { scope: 'Roblox game', action: 'Warned in the game', reason: text, color: COLORS.warn });
    return `Warning sent. If @${user.name} is playing, it pops up on their screen.`;
  }
  if (action === 'gameunban') {
    requireGame(ctx);
    const user = await findUser(ctx, input);
    const current = await ctx.cloud.getRestriction(user.id);
    if (!current.banned) throw new UserError(`@${user.name} isn't banned from the game.`);
    await ctx.cloud.setRestriction(user.id, { active: false });
    await logAction(ctx, client, user, { scope: 'Roblox game', action: 'Unbanned from the game', reason, color: COLORS.ok });
    return `@${user.name} can join the game again.`;
  }
  if (action === 'addmod' || action === 'removemod') {
    requireGame(ctx);
    const user = await findUser(ctx, input);
    if (action === 'addmod') {
      if (ctx.moderators.has(user.id)) throw new UserError(`@${user.name} is already a moderator.`);
      ctx.moderators.add(user.id, { name: user.name, addedBy: by });
    } else {
      if (!ctx.moderators.remove(user.id)) throw new UserError(`@${user.name} isn't a moderator.`);
    }
    const results = await syncModerators(ctx);
    const ok = results.filter((r) => r.ok).length;
    await logAction(ctx, client, user, { scope: 'Roblox game', action: action === 'addmod' ? 'Made a moderator' : 'Removed as moderator', details: `${ok}/${results.length} games updated`, color: COLORS.ok });
    const failed = results.filter((r) => !r.ok).map((r) => `game ${r.universeId}: ${r.error}`);
    return `@${user.name} ${action === 'addmod' ? 'is now a moderator' : 'is no longer a moderator'} (${ok}/${results.length} games updated).${failed.length ? ` Problems: ${failed.join('; ')}` : ''}`;
  }

  throw new UserError('Unknown action.');
}

// ---------------------------------------------------------------- server

function startDashboard(ctx, client, { host = ctx.config.dashboardOnNetwork ? '0.0.0.0' : '127.0.0.1', log = console, sessionPath, usersPath, activityPath, invitesPath, extrasPath, signinsPath } = {}) {
  const password = ctx.config.dashboardPassword;
  if (!password) return null;
  ensureStores(ctx);
  const { DashExtras } = require('./dash/store');
  const extras = new DashExtras(extrasPath); // v36: each account's own look, to-dos, saved replies, team notice
  const signins = new (require('./dash/signins').SignInLog)(signinsPath); // sign-in log (v44: with IP addresses, owner only)
  const startedAt = Date.now();
  let lastLiveRefresh = 0; // "Refresh now" on the live player list: at most every 10 seconds
  // How many people are waiting for a Quiz Centre promotion (checked at most every 2 minutes).
  let quizWaiting = { at: 0, value: null };
  async function quizWaitingCount() {
    if (!(ctx.cloud && ctx.cloud.configured)) return null;
    if (Date.now() - quizWaiting.at < 120_000) return quizWaiting.value;
    const value = await readPending(ctx).then((r) => r.people.length).catch(() => null);
    quizWaiting = { at: Date.now(), value };
    return value;
  }
  const invites = new InviteStore(invitesPath || path.join(DATA_DIR, 'dashboard-invites.json'));
  // The address put in invite links: DASHBOARD_URL, or this computer's address (worked out once the server starts).
  let autoBase = null;
  const inviteBase = () => ctx.config.dashboardUrl || autoBase || `http://localhost:${ctx.config.dashboardPort}`;
  const baseIsLocal = () => /^https?:\/\/(localhost|127\.)/i.test(inviteBase());
  const groupName = async () => {
    const info = await ctx.roblox.getGroupInfo().catch(() => null);
    return info && info.name ? info.name : 'group';
  };

  // Dashboard activity log: logins, actions and account changes (newest last, 180 days, up to 20,000).
  const adminLog = require('./features/adminLog');
  const activityFile = activityPath || path.join(DATA_DIR, 'dashboard-activity.json');
  let activity = [];
  try {
    const saved = JSON.parse(fs.readFileSync(activityFile, 'utf8'));
    if (Array.isArray(saved)) activity = saved;
    // v37: IP addresses are no longer kept. Remove them from old "Logged in" entries.
    let scrubbed = 0;
    for (const a of activity) {
      if (a && a.what === 'Logged in' && typeof a.details === 'string' && / · [0-9a-f.:]+$/i.test(a.details)) {
        a.details = a.details.replace(/ · [0-9a-f.:]+$/i, '');
        scrubbed += 1;
      }
    }
    if (scrubbed) writePrivate(activityFile, JSON.stringify(activity));
  } catch (err) {
    if (err.code !== 'ENOENT') keepDamaged(activityFile, err.message); // v52: a damaged log is kept, not replaced
  }
  const ukWhen = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  function record(who, what, details = '', ok = true, server = '', content = '') {
    const entry = { at: Date.now(), who: String(who || ''), what: String(what).slice(0, 80), details: String(details || '').slice(0, 300), ok: Boolean(ok), kind: adminLog.kindOf(what) };
    if (server) entry.server = String(server).slice(0, 80);
    if (content) entry.content = String(content).slice(0, 2000); // the words that were sent (shown to the owner only)
    activity.push(entry);
    if (activity.length > 20_000 || activity[0].at < Date.now() - adminLog.KEEP_DAYS * 86_400_000) activity = adminLog.trim(activity);
    try {
      fs.mkdirSync(path.dirname(activityFile), { recursive: true });
      writePrivate(activityFile, JSON.stringify(activity));
    } catch (err) {
      log.error(`Dashboard: couldn't save the activity log (${err.message}).`);
    }
    // Owner alerts add-on: tell the owner about other people's changes
    require('./extras/owner').onRecord(ctx, client, entry, { isOwner: (n) => users.isOwner(n) }).catch(() => {});
  }

  const users = new DashboardUsers(usersPath || path.join(DATA_DIR, 'dashboard-users.json'), {
    ownerName: ctx.config.dashboardUsername || 'admin',
    ownerPassword: password,
  });
  if (ctx.links) users.trustDiscordLinks(ctx.links);
  ctx.dashUsers = users; // v48: Discord commands can follow the staff-account tick-boxes
  require('./more/guard').installPanicGuard(ctx); // ranks and bans pause while the panic button is on
  // Panic button: log out everyone except the owner
  ctx.onPanic = (on) => {
    if (!on) return;
    for (const [h, sess] of sessions) if (!users.isOwner(sess.user)) sessions.delete(h);
    saveSessions();
  };
  // Weekly report: who did the most on the dashboard
  ctx.activitySummary = (since) => {
    const by = {};
    for (const a of activity) {
      if (a.at < since || !a.who) continue;
      const k = a.who;
      const o = by[k] || (by[k] = { who: k, count: 0, failed: 0 });
      if (a.ok) o.count += 1;
      else o.failed += 1;
    }
    return Object.values(by).sort((x, y) => y.count - x.count);
  };
  // The owner's Discord account (for rank watch and owner alerts): linked by invite, or by /verify on their proven Roblox account
  ctx.ownerName = () => ctx.config.dashboardUsername || 'admin';
  ctx.ownerDiscordId = () => {
    const o = users.get(ctx.ownerName());
    if (!o) return null;
    return o.discordId || (o.roblox && ctx.links ? ctx.links.findByRoblox(Number(o.roblox.id)) : null);
  };
  if (!ctx.servers) ctx.servers = new (require('./servers').ServerStore)();
  require('./servers').applyMainSettings(ctx);

  // ---- v22 features: phone notifications, scheduled announcements, stats
  ctx.push.subject = /^https:\/\//.test(ctx.config.dashboardUrl || '') ? ctx.config.dashboardUrl : null;
  ctx.notifyStaff = (topic, message) => {
    const { TOPICS } = require('./features/push');
    const perm = TOPICS[topic] && TOPICS[topic].perm;
    ctx.push.notify(topic, message, { allowed: (name) => {
      const a = users.get(name);
      return Boolean(a && a.enabled && (!perm || [].concat(perm).some((p) => can(a, p))));
    } }).catch((err) => log.error(`Dashboard: notification failed (${err.message}).`));
  };
  const featureTimers = [...require('./features').startFeatureJobs(ctx)];
  featureTimers.push(require('./features').every(30_000, 'scheduled announcements', () => ctx.scheduled.runDue(async (item, part) => {
    const who = users.get(item.by);
    if (!who || !who.enabled) throw new Error(`the account ${item.by} no longer exists or is switched off`);
    const sctxFor = item.guildId && isOurServer(ctx, item.guildId) ? scopeCtx(ctx, item.guildId) : ctx;
    if (part === 'discord') {
      return runAction(sctxFor, client, item.discordChannelId ? { action: 'discordpost', channelId: item.discordChannelId, message: item.message, title: item.title } : { action: 'discordannounce', message: item.message, title: item.title }, who);
    }
    if (part === 'game') return runAction(ctx, client, { action: 'gameannounce', message: item.message, universeId: item.universeId || '' }, who);
    return runAction(ctx, client, { action: 'shout', message: item.message }, who);
  }), false));
  const serverName = (id) => {
    const g = client && client.guilds ? client.guilds.cache.get(String(id)) : null;
    return g ? g.name : (ctx.servers.get(id).name || 'Discord server');
  };
  const robloxProofs = new Map(); // account name (lower case) -> { id, name, code, expires }
  const { makeCode, codeIsInProfile } = require('./robloxProof');
  /** Throws if someone else already uses this Roblox account. */
  const checkRobloxFree = (robloxId, accountName) => {
    const other = users.findByRoblox(robloxId, accountName);
    if (other) throw new UserError(`That Roblox account is already used by the dashboard account ${other}.`);
  };

  // A short fingerprint of each account's current password. A login stops working
  // when its account is removed or its password changes.
  const ownerFp = crypto.createHash('sha256').update(`dashboard:${users.ownerName.toLowerCase()}:${password}`).digest('hex').slice(0, 24);
  const accountFp = (name) => {
    if (users.isOwner(name)) return ownerFp;
    const u = users.users[String(name).toLowerCase()];
    return u ? crypto.createHash('sha256').update(u.hash).digest('hex').slice(0, 24) : null;
  };

  // Logged-in devices, saved to disk so a restart doesn't log everyone out.
  // Only a hash of each login token is saved.
  const sessionFile = sessionPath || path.join(DATA_DIR, 'dashboard-sessions.json');
  const sessions = new Map(); // sha256(token) -> { expiry, user, fp }
  const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
  try {
    const saved = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
    for (const [h, sess] of Object.entries((saved && saved.sessions) || {})) {
      if (sess && typeof sess === 'object' && sess.expiry > Date.now()) {
        sessions.set(h, sess);
      }
    }
  } catch {
    // no saved logins yet
  }
  function saveSessions() {
    try {
      fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
      const now = Date.now();
      for (const [h, sess] of sessions) if (sess.expiry < now) sessions.delete(h);
      writePrivate(sessionFile, JSON.stringify({ sessions: Object.fromEntries(sessions) }));
    } catch (err) {
      log.error(`Dashboard: couldn't save logins (${err.message}).`);
    }
  }
  function endSessionsOf(name, note = 'Signed out (account changed)') {
    const key = String(name).toLowerCase();
    let n = 0;
    for (const [h, sess] of sessions) if (sess.user.toLowerCase() === key) { sessions.delete(h); n += 1; }
    saveSessions();
    if (n) signins.add('ended', (users.get(name) || { name }).name, { note: `${note} · ${n} device${n === 1 ? '' : 's'}` });
    return n;
  }
  // Looks up a Roblox username typed on the dashboard. Empty = none.
  async function robloxAccountFor(input) {
    const q = str(input, 40);
    if (!q) return null;
    if (!/^[A-Za-z0-9_]{3,20}$/.test(q) && !/^\d{1,15}$/.test(q)) throw new UserError('That isn\'t a valid Roblox username.');
    const user = await ctx.roblox.resolveUser(q);
    if (!user) throw new UserError(`No Roblox account is called ${q}.`);
    return { id: user.id, name: user.name };
  }
  const failures = new Map(); // username -> [times]
  let allFailures = [];
  const loginTickets = new Map(); // waiting for a two-step code: ticket -> { user, expires, tries }
  // Pages someone can still use before they've turned on a required two-step login.
  const VIEW_ONLY_OK = new Set(['/api/logout', '/api/mypassword', '/api/prefs', '/api/me', '/api/2fa', '/api/qrlogin/approve', '/api/myavatar', '/api/push', '/api/tour']);
  const qrLogins = new Map(); // id -> { secret, code, created, device, approvedBy }
  const QR_MS = 3 * 60_000;
  const TWO_STEP_FREE = new Set(['/api/overview', '/api/2fa', '/api/myroblox', '/api/logout', '/api/logoutothers', '/api/devices', '/api/mypassword', '/api/mysessions', '/api/branding', '/api/push']);
  const needsTwoStep = (secSet, account) => {
    if (ctx.security.hasTwoStep(account.name)) return false;
    if (account.require2fa) return true; // set on this account by an admin (Staff accounts)
    if (!secSet || secSet.require2fa === 'off') return false;
    if (secSet.require2fa === 'everyone') return true;
    if (secSet.require2fa === 'admins') return can(account, 'accounts');
    return ['accounts', 'ranks', 'groupban', 'gameban', 'bulk', 'shutdown', 'moderators', 'discordmod'].some((p) => can(account, p));
  };

  /**
   * The IP address a request came from (v44: kept in the owner's sign-in log). When the bot's own
   * computer passes the request on (Tailscale Serve/Funnel), the real address is in X-Forwarded-For.
   */
  const ipOf = (req) => {
    const plain = (a) => String(a || '').trim().replace(/^::ffff:/i, '');
    const direct = plain(req.socket && req.socket.remoteAddress);
    const local = direct === '127.0.0.1' || direct === '::1';
    const fwd = local ? plain(String(req.headers['x-forwarded-for'] || '').split(',')[0]) : '';
    const isIp = (a) => require('node:net').isIP(a) !== 0;
    const ip = fwd && isIp(fwd) ? fwd : direct;
    return isIp(ip) ? ip : '';
  };
  /** Where a request came from: the browser's own ID cookie, a friendly name and the IP address. */
  const deviceOf = (req) => {
    const m = /(?:^|;\s*)dd=([a-f0-9]{32})/.exec(req.headers.cookie || '');
    return { id: m ? m[1] : null, label: deviceName(req.headers['user-agent']), ip: ipOf(req) };
  };

  /** Logs someone in: a session cookie, plus a lasting device cookie so new devices can be spotted. */
  const LOCKED_MESSAGE = () => `This account is locked after too many wrong passwords. Ask ${users.ownerName} (the owner) to unlock it.`;
  /** A staff account was just locked: note it and tell the owner. */
  function accountLocked(name, device, now, ip = '') {
    record(name, 'Account locked', `Too many wrong passwords · ${device}`, false);
    signins.add('failed', name, { device, ip, note: 'Account locked: the owner has to unlock it' }, now);
    log.log(`Dashboard: ${name}'s account is locked after too many wrong passwords. Unlock it on Staff accounts.`);
    if (ctx.push) ctx.push.notify('logins', { title: 'Account locked', body: `${name} is locked after too many wrong passwords. Unlock it on Staff accounts.`, url: '/#staff' }, { only: users.ownerName, allowed: () => true }).catch(() => {});
  }

  function finishLogin(req, res, account, now, backupLeft = null) {
    const token = crypto.randomBytes(32).toString('hex');
    const dev = deviceOf(req);
    const deviceId = dev.id || crypto.randomBytes(16).toString('hex');
    sessions.set(hashToken(token), { expiry: now + SESSION_MS, user: account.name, fp: accountFp(account.name), created: now, lastSeen: now, device: dev.label, ip: dev.ip });
    saveSessions();
    log.log(`Dashboard: ${account.name} logged in.`);
    record(account.name, 'Logged in', dev.label);
    const isNew = ctx.security.noteDevice(account.name, deviceId, dev.label, now);
    signins.add('in', account.name, { device: dev.label, ip: dev.ip, newDevice: isNew && ctx.security.rec(account.name).devices.length > 1, twoStep: ctx.security.hasTwoStep(account.name) }, now);
    if (isNew) alertNewDevice(account, dev).catch((err) => log.error(`Dashboard: couldn't send the new-device alert (${err.message}).`));
    const cookies = [
      `dash=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`,
      `dd=${deviceId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${5 * 365 * 86400}`,
    ];
    return send(res, 200, { ok: true, backupLeft, mustChange: Boolean(account.mustChange) }, { 'Set-Cookie': cookies });
  }

  /** "New login" alert: DM to the account's Discord (from its invite or /verify), and a phone notification. */
  async function alertNewDevice(account, dev) {
    const known = ctx.security.rec(account.name).devices.length;
    if (known <= 1) return; // their very first login isn't news
    const text = `Your staff account **${account.name}** just logged in on a new device: ${dev.label}, ${new Date().toLocaleString('en-GB', { timeZone: 'Europe/London' })}.\nIf this wasn't you, change your password now and sign out the other devices in My account.`;
    let discordId = account.discordId || null;
    if (!discordId && account.roblox && ctx.links) discordId = ctx.links.findByRoblox(account.roblox.id);
    if (discordId && client) {
      const u = await client.users.fetch(discordId).catch(() => null);
      if (u) await sendDm(u, { title: 'New login', description: text, color: COLORS.warn, timestamp: true }).catch(() => false);
    }
    if (ctx.push) await ctx.push.notify('logins', { title: 'New login', body: `${account.name}: ${dev.label}`, url: '/#account' }, { only: account.name });
  }

  // Pictures: the group icon, and a photo of the cafe. Put a file called
  // dashboard-photo.jpg (or .png) in the bot folder to use your own photo;
  // otherwise the game's thumbnail is used.
  const BOT_DIR = path.join(__dirname, '..');
  const photoFile = ['dashboard-photo.jpg', 'dashboard-photo.jpeg', 'dashboard-photo.png', 'dashboard-photo.webp']
    .map((n) => path.join(BOT_DIR, n))
    .find((f) => fs.existsSync(f));
  let branding = null;
  let brandingAt = 0;
  async function getBranding() {
    if (branding && Date.now() - brandingAt < 10 * 60_000) return branding;
    const [info, icon, thumb] = await Promise.all([
      ctx.roblox.getGroupInfo().catch(() => null),
      ctx.roblox.getGroupIcon ? ctx.roblox.getGroupIcon().catch(() => null) : null,
      !photoFile && ctx.config.universeId && ctx.roblox.getGameThumbnail ? ctx.roblox.getGameThumbnail(ctx.config.universeId).catch(() => null) : null,
    ]);
    branding = { name: info ? info.name : 'Staff dashboard', icon, photo: photoFile ? '/photo' : thumb };
    brandingAt = Date.now();
    return branding;
  }

  const files = {};
  for (const [route, [file, type]] of Object.entries(FILES)) files[route] = { body: fs.readFileSync(path.join(PAGE_DIR, file)), type };

  function send(res, status, body, headers = {}) {
    const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
    res.writeHead(status, {
      'Content-Type': isJson ? 'application/json; charset=utf-8' : headers['Content-Type'],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://*.rbxcdn.com https://cdn.discordapp.com https://media.discordapp.net https://i.imgur.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      ...headers,
    });
    res.end(isJson ? JSON.stringify(body) : body);
  }

  function sessionOf(req) {
    const m = /(?:^|;\s*)dash=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    if (!m) return null;
    const key = hashToken(m[1]);
    const sess = sessions.get(key);
    const account = sess ? users.get(sess.user) : null;
    const panicked = sess && require('./more/guard').isPanic(ctx) && !users.isOwner(sess.user);
    if (!sess || panicked || sess.expiry < Date.now() || !account || !account.enabled || sess.fp !== accountFp(sess.user)) {
      if (sessions.delete(key)) saveSessions();
      return null;
    }
    const now = Date.now();
    if (!sess.lastSeen || now - sess.lastSeen > 60_000) {
      sess.lastSeen = now;
      saveSessions();
    }
    return { key, account };
  }
  function sessionsSummary() {
    const out = {};
    for (const sess of sessions.values()) {
      const k = sess.user.toLowerCase();
      const o = out[k] || (out[k] = { devices: 0, lastSeen: null });
      o.devices += 1;
      const seen = sess.lastSeen || sess.created || null;
      if (seen && (!o.lastSeen || seen > o.lastSeen)) o.lastSeen = seen;
    }
    return out;
  }

  function readJson(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 16_384) {
          reject(new UserError('Request too large.'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        try {
          resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
        } catch {
          reject(new UserError('Bad request.'));
        }
      });
      req.on('error', reject);
    });
  }

  /** "Needs attention" on the Overview: things waiting for someone, for this account's permissions. */
  async function needsAttention(account) {
    const out = [];
    const add = (count, label, page) => {
      if (count > 0) out.push({ count, label, page });
    };
    const mine = (x) => String(x.guildId || ctx.config.serverId) === String(ctx.config.serverId) || can(account, 'accounts');
    if (can(account, 'ranks')) {
      add(ctx.promotions.pending().length, 'promotion requests to decide', 'promotions');
      add(ctx.loa ? ctx.loa.items.filter((x) => x.status === 'pending' && mine(x)).length : 0, 'leave requests to decide', 'activity');
      add(ctx.applications ? ctx.applications.items.filter((x) => x.status === 'pending' && mine(x)).length : 0, 'staff applications to read', 'apps');
      add(await quizWaitingCount().catch(() => 0) || 0, 'people waiting for a Quiz Centre promotion', 'quiz');
    }
    if (can(account, 'ranks') || can(account, 'discordtools')) add(ctx.tickets ? ctx.tickets.items.filter((x) => x.status === 'open' && mine(x)).length : 0, 'open tickets', 'apps');
    if (can(account, 'joinrequests')) add((ctx.addonState.get('joinFlagged', []) || []).length, 'join requests flagged for a staff check', 'group');
    if (can(account, 'announce')) add(ctx.scheduled.items.filter((x) => ['failed', 'partly posted', 'missed'].includes(x.status) && Date.now() - x.at < 3 * 86400_000).length, 'scheduled announcements that didn\'t fully post', 'announce');
    if (can(account, 'accounts')) {
      const h = ctx.addonState.get('health', null);
      if (h && (h.cookie === false || h.apikey === false)) out.push({ count: 1, label: `${h.cookie === false ? 'the Roblox login (cookie)' : 'the API key'} has stopped working`, page: 'addons', bad: true });
    }
    return out;
  }

  // ---- v22 routes: two-step login, devices, promotion requests, training, staff profile,
  // inactivity, scheduled announcements, stats, phone notifications, undo
  async function extraRoutes({ route, req, res, url, account, session, sctx, sGuildId, inServer }) {
    const POST = req.method === 'POST';
    const F = require('./features/routes');
    const reply = (status, body, headers) => send(res, status, body, headers);
    const env = { ctx, client, users, reply, readJson, record, can, account, session, sessions, saveSessions, hashToken, runAction, sctx, sGuildId, inServer, deviceOf, req, url, log, endSessionsOf, extras, signins, activity: () => activity };
    return F.handle(route, POST, env);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = url.pathname;

      // Home screen / browser tab picture: the owner's upload or the group icon, else the built-in one
      if (req.method === 'GET' && ['/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png'].includes(route)) {
        const own = require('./appIcon').current();
        if (own) return send(res, 200, own.body, { 'Content-Type': own.type, 'Cache-Control': 'max-age=3600' });
      }
      if (req.method === 'GET' && files[route]) return send(res, 200, files[route].body, { 'Content-Type': files[route].type });

      // Public cafe status page (status page add-on). No login, nothing about the dashboard.
      if (req.method === 'GET' && (route === '/status' || route === '/status.json')) {
        if (!ctx.addons.enabled('statuspage')) return send(res, 404, { error: 'Not found' });
        const reports = require('./more/reports');
        const d = await reports.statusData(ctx);
        if (route === '/status.json') return send(res, 200, d, { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
        return send(res, 200, reports.statusPage(d), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'" });
      }
      // Uptime check for a service like UptimeRobot: /health/<private code>. 200 = fine, 503 = a problem.
      if (req.method === 'GET' && /^\/health\/[0-9a-f]{32}$/.test(route)) {
        const more = require('./more');
        if (route.slice(8) !== more.ms(ctx).token()) return send(res, 404, { error: 'Not found' });
        const h = more.reports.healthCheck(ctx, client);
        return send(res, h.ok ? 200 : 503, h, { 'Cache-Control': 'no-store' });
      }

      // Personal shift calendars (shift tools add-on): /cal/<private token>.ics, no login (calendar apps can't log in)
      if (req.method === 'GET' && /^\/cal\/[0-9a-f]{36}\.ics$/.test(route)) {
        const sp = require('./staffplus');
        const who = sp.C.on(ctx, 'shifttools') ? sp.C.sp(ctx).byCalToken(route.slice(5, -4)) : null;
        if (!who) return send(res, 404, { error: 'Not found' });
        return send(res, 200, sp.shifts.calendarFor(ctx, who.robloxId), { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' });
      }

      if (!route.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

      // Writes must come from the dashboard page itself (stops other websites sending requests).
      const pictureUpload = (route === '/api/appicon' || route === '/api/myavatar' || route === '/api/botupdate' || route === '/api/evidence' || route === '/api/placepublish') && String(req.headers['content-type'] || '') === 'application/octet-stream';
      if ((req.method === 'POST' || req.method === 'DELETE') && (req.headers['x-dashboard'] !== '1' || (!pictureUpload && req.method === 'POST' && !String(req.headers['content-type'] || '').startsWith('application/json')))) {
        return send(res, 403, { error: 'Forbidden' });
      }

      if (route === '/api/branding' && req.method === 'GET') {
        require('./appIcon').refreshGroupIcon(ctx.roblox).catch(() => {}); // in the background, at most once a day
        return send(res, 200, { ...(await getBranding()), loginMessage: extras.loginMessage || '' });
      }
      if (route === '/photo' && req.method === 'GET') {
        if (!photoFile) return send(res, 404, { error: 'Not found' });
        const type = /\.png$/i.test(photoFile) ? 'image/png' : /\.webp$/i.test(photoFile) ? 'image/webp' : 'image/jpeg';
        return send(res, 200, fs.readFileSync(photoFile), { 'Content-Type': type, 'Cache-Control': 'max-age=600' });
      }

      // Log in on this device by scanning a code with a phone that's already logged in
      if (route === '/api/qrlogin/start' && req.method === 'POST') {
        const now = Date.now();
        for (const [k, v] of qrLogins) if (now - v.created > QR_MS) qrLogins.delete(k);
        if (qrLogins.size > 30) return send(res, 429, { error: 'Too many waiting. Try again in a few minutes.' });
        const id = crypto.randomBytes(9).toString('base64url');
        const secret = crypto.randomBytes(24).toString('hex');
        const code = String(crypto.randomInt(100, 1000)) + '-' + String(crypto.randomInt(100, 1000));
        qrLogins.set(id, { secret, code, created: now, device: deviceOf(req).label, approvedBy: null });
        return send(res, 200, { id, secret, code, expiresIn: QR_MS / 1000 });
      }
      if (route === '/api/qrlogin/qr' && req.method === 'GET') {
        // The picture of a phone-login link. Only links back to this dashboard are drawn.
        const text = String(url.searchParams.get('text') || '').slice(0, 200);
        if (!/^https?:\/\/[^\s/]+\/#approve=[\w-]{6,30}$/.test(text)) return send(res, 400, { error: 'Bad code.' });
        const png = await require('qrcode').toBuffer(text, { width: 220, margin: 1 });
        return send(res, 200, png, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      }
      if (route === '/api/qrlogin/poll' && req.method === 'POST') {
        const body = await readJson(req);
        const q = qrLogins.get(str(body.id, 30));
        if (!q || q.secret !== str(body.secret, 60) || Date.now() - q.created > QR_MS) return send(res, 410, { error: 'This code has run out. Make a new one.' });
        if (!q.approvedBy) return send(res, 200, { waiting: true });
        qrLogins.delete(str(body.id, 30));
        const acc = users.get(q.approvedBy);
        if (!acc || !acc.enabled) return send(res, 403, { error: 'That account is switched off.' });
        signins.add('in', acc.name, { device: deviceOf(req).label, ip: ipOf(req), note: 'Approved from their phone' });
        return finishLogin(req, res, acc, Date.now());
      }
      if (route === '/api/login' && req.method === 'POST') {
        const now = Date.now();
        const body = await readJson(req);
        const name = str(body.username, 40).toLowerCase();
        const recent = (failures.get(name) || []).filter((t) => now - t < 10 * 60_000);
        allFailures = allFailures.filter((t) => now - t < 10 * 60_000);
        const known = users.get(name); // for the sign-in log: the proper name, if the account exists
        const who = known ? known.name : name;
        const devName = deviceOf(req).label;
        if (users.isLocked(name)) {
          signins.add('failed', who, { device: devName, ip: ipOf(req), note: 'Account locked (too many wrong passwords)' }, now);
          return send(res, 403, { error: LOCKED_MESSAGE(), locked: true });
        }
        // Real staff accounts are locked after 5 wrong passwords, so the all-names limit only
        // applies to names that aren't accounts (a flood of guesses can't lock everyone out).
        if (recent.length >= 5 || (allFailures.length >= 30 && !known)) {
          if (name) signins.add('failed', who, { device: devName, ip: ipOf(req), note: 'Too many wrong passwords (waiting 10 minutes)' }, now);
          return send(res, 429, { error: 'Too many wrong passwords. Wait 10 minutes.' });
        }
        if (require('./more/guard').isPanic(ctx) && !users.isOwner(name)) {
          signins.add('failed', who, { device: devName, ip: ipOf(req), note: 'Dashboard locked (panic button)' }, now);
          return send(res, 403, { error: 'The dashboard is locked by the owner right now. Try again later.' });
        }
        const account = users.check(name, body.password);
        if (!account) {
          recent.push(now);
          failures.set(name, recent);
          allFailures.push(now);
          if (name) record(name, 'Wrong password', '', false);
          if (name) signins.add('failed', who, { device: devName, ip: ipOf(req), note: known ? 'Wrong password' : 'No account with that name' }, now);
          const w = users.wrongPassword(name, now);
          if (w && w.justLocked) {
            accountLocked(who, devName, now, ipOf(req));
            return send(res, 403, { error: LOCKED_MESSAGE(), locked: true });
          }
          return send(res, 401, { error: 'Wrong username or password.' });
        }
        failures.delete(name);
        users.clearFailed(account.name);
        if (!account.enabled) {
          signins.add('failed', account.name, { device: devName, ip: ipOf(req), note: 'Account switched off' }, now);
          return send(res, 403, { error: 'This account has been switched off. Ask an admin.' });
        }
        if (users.tempExpired(account.name, now)) {
          signins.add('failed', account.name, { device: devName, ip: ipOf(req), note: 'Temporary password ran out' }, now);
          return send(res, 403, { error: 'Your temporary password has run out. Ask an admin to send you a new one.' });
        }
        // Two-step login: the password was right, now the code from their app.
        if (ctx.security.hasTwoStep(account.name)) {
          const ticket = crypto.randomBytes(24).toString('hex');
          for (const [k, t] of loginTickets) if (t.expires < now) loginTickets.delete(k);
          loginTickets.set(ticket, { user: account.name, expires: now + 5 * 60_000, tries: 0 });
          return send(res, 200, { ok: true, needCode: true, ticket });
        }
        return finishLogin(req, res, account, now);
      }
      if (route === '/api/login/code' && req.method === 'POST') {
        const now = Date.now();
        const body = await readJson(req);
        const t = loginTickets.get(str(body.ticket, 64));
        if (!t || t.expires < now) return send(res, 401, { error: 'That took too long. Log in again.', restart: true });
        t.tries += 1;
        if (t.tries > 5) {
          loginTickets.delete(str(body.ticket, 64));
          record(t.user, 'Too many wrong two-step codes', '', false);
          signins.add('failed', t.user, { device: deviceOf(req).label, ip: ipOf(req), note: 'Too many wrong two-step codes', twoStep: true }, now);
          return send(res, 429, { error: 'Too many wrong codes. Log in again.', restart: true });
        }
        const account = users.get(t.user);
        if (!account || !account.enabled) return send(res, 401, { error: 'Log in again.', restart: true });
        if (account.locked) { loginTickets.delete(str(body.ticket, 64)); return send(res, 403, { error: LOCKED_MESSAGE(), locked: true, restart: true }); }
        const v = ctx.security.verify(account.name, body.code, now);
        if (!v.ok) {
          record(account.name, 'Wrong two-step code', '', false);
          signins.add('failed', account.name, { device: deviceOf(req).label, ip: ipOf(req), note: 'Wrong two-step code', twoStep: true }, now);
          const w = users.wrongPassword(account.name, now, 'wrong passwords or two-step codes');
          if (w && w.justLocked) {
            loginTickets.delete(str(body.ticket, 64));
            accountLocked(account.name, deviceOf(req).label, now, ipOf(req));
            return send(res, 403, { error: LOCKED_MESSAGE(), locked: true, restart: true });
          }
          return send(res, 401, { error: "That code isn't right. Type the newest 6-digit code from your app (or a backup code)." });
        }
        loginTickets.delete(str(body.ticket, 64));
        users.clearFailed(account.name);
        if (v.usedBackup) record(account.name, 'Used a backup code', `${v.backupLeft} left`);
        return finishLogin(req, res, account, now, v.usedBackup ? v.backupLeft : null);
      }

      // Setting up an account from a Discord invite link (no login yet).
      if ((route === '/api/setup/check' || route === '/api/setup') && req.method === 'POST') {
        const now = Date.now();
        allFailures = allFailures.filter((t) => now - t < 10 * 60_000);
        const setupFails = (failures.get('#setup') || []).filter((t) => now - t < 10 * 60_000);
        if (setupFails.length >= 20) return send(res, 429, { error: 'Too many tries. Wait 10 minutes.' });
        const body = await readJson(req);
        const token = typeof body.token === 'string' ? body.token : '';
        const invite = invites.find(token);
        if (!invite) {
          setupFails.push(now);
          failures.set('#setup', setupFails);
          return send(res, 400, { error: 'This setup link has already been used or has run out. Ask an admin to send you a new invite.' });
        }
        const existing = users.findByDiscord(invite.discordId);
        if (existing) return send(res, 400, { error: `Your Discord account already has a dashboard account called ${existing.name}. Log in with that instead.` });
        // Staff must have linked their Discord account to Roblox with /verify first.
        const verified = ctx.links.get(invite.discordId);
        if (route === '/api/setup/check') {
          return send(res, 200, {
            ok: true,
            discordName: invite.discordName,
            invitedBy: invite.by,
            expires: invite.expires,
            verified: Boolean(verified),
            robloxName: verified ? verified.name : null,
            suggested: suggestUsername(verified ? verified.name : invite.discordName),
            group: await groupName(),
          });
        }
        if (!verified) throw new UserError('Verify your Roblox account first: in the Discord server, type /verify followed by your Roblox username and follow the steps. Then come back to this page.');
        const pass = typeof body.password === 'string' ? body.password : '';
        if (pass !== body.confirm) throw new UserError("The two passwords don't match.");
        const made = users.add(str(body.username, 40), pass, invite.perms, `${invite.by} (Discord invite)`, { id: verified.robloxId, name: verified.name }, invite.discordId);
        invites.use(token);
        const newToken = crypto.randomBytes(32).toString('hex');
        sessions.set(hashToken(newToken), { expiry: now + SESSION_MS, user: made.name, fp: accountFp(made.name), created: now, lastSeen: now });
        saveSessions();
        record(made.name, 'Set up account from Discord invite', `Discord: ${invite.discordName} · Roblox: ${verified.name} · invited by ${invite.by}`);
        log.log(`Dashboard: ${made.name} set up their account from a Discord invite.`);
        return send(res, 200, { ok: true, name: made.name }, { 'Set-Cookie': `dash=${newToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}` });
      }

      const session = sessionOf(req);
      if (!session) return send(res, 401, { error: 'Please log in.' });
      const { account } = session;

      // Dashboard security add-on: log out after a while unused, and make some accounts use two-step login.
      const secSet = ctx.addons && ctx.addons.enabled('security') ? ctx.addons.settings('security') : null;
      const sessRec = sessions.get(session.key);
      if (sessRec) {
        // The page says how long ago they last touched it (automatic refreshes don't count).
        // Without that (e.g. a page left closed), the last time it did say counts.
        const idleSecs = Number(req.headers['x-idle']);
        const told = req.headers['x-idle'] !== undefined && Number.isFinite(idleSecs) && idleSecs >= 0;
        const lastUse = told ? Date.now() - idleSecs * 1000 : sessRec.lastActive || sessRec.lastSeen || sessRec.created || Date.now();
        // The shorter of: the team limit (security add-on) and this account's own auto-lock (My account > Appearance)
        const limits = [secSet && secSet.idleMinutes > 0 ? secSet.idleMinutes : 0, extras.prefsOf(account.name).autoLock || 0].filter((n) => n > 0);
        const idleLimit = limits.length ? Math.min(...limits) : 0;
        if (idleLimit > 0 && Date.now() - lastUse > idleLimit * 60_000) {
          sessions.delete(session.key);
          saveSessions();
          record(account.name, 'Logged out (not used for a while)');
          signins.add('locked', account.name, { device: sessRec.device || '', note: `Not used for ${idleLimit} minute${idleLimit === 1 ? '' : 's'}` });
          return send(res, 401, { error: `You were logged out after ${idleLimit} minute${idleLimit === 1 ? '' : 's'} without using the dashboard. Log in again.`, idle: true });
        }
        if (told) sessRec.lastActive = lastUse;
        if (told && idleSecs < 120) extras.markActive(account.name); // "When is the team online" (Team page)
      }
      // A temporary password: they must choose their own before anything else works
      if (account.mustChange && !['/api/mypassword', '/api/logout', '/api/branding'].includes(route)) {
        return send(res, 403, { error: 'Choose your own password first.', mustChange: true });
      }
      if (needsTwoStep(secSet, account) && !TWO_STEP_FREE.has(route)) {
        return send(res, 403, { error: 'Turn on two-step login first: go to My account > Two-step login.', need2fa: true });
      }
      // View-only accounts can look at everything but change nothing (except their own login and look)
      if (account.viewOnly && (req.method === 'POST' || req.method === 'DELETE') && !VIEW_ONLY_OK.has(route)) {
        return send(res, 403, { error: "This is a view-only account, so it can't change anything. Ask an admin if you need to." });
      }
      // Which Discord server the page has picked (admins can switch; everyone else uses the main one).
      const pickedServer = String(req.headers['x-server'] || '');
      const sctx = pickedServer && can(account, 'accounts') && isOurServer(ctx, pickedServer) ? scopeCtx(ctx, pickedServer) : ctx;
      const sGuildId = String(sctx.config.serverId);
      const inServer = (x) => String(x.guildId || ctx.config.serverId) === sGuildId;

      if (route === '/api/logout' && req.method === 'POST') {
        const ending = sessions.get(session.key);
        sessions.delete(session.key);
        saveSessions();
        record(account.name, 'Logged out');
        signins.add('out', account.name, { device: (ending && ending.device) || deviceOf(req).label, ip: ipOf(req) });
        return send(res, 200, { ok: true }, { 'Set-Cookie': 'dash=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
      }
      if (route === '/api/overview' && req.method === 'GET') {
        const o = await overview(ctx, account);
        const need2fa = needsTwoStep(secSet, account);
        return send(res, 200, { ...o, need2fa, attention: need2fa ? [] : await needsAttention(account) });
      }
      if (route === '/api/mypassword' && req.method === 'POST') {
        const body = await readJson(req);
        if (account.owner) throw new UserError('Your password is DASHBOARD_PASSWORD in settings.txt. Change it there and restart the bot.');
        const firstTime = Boolean(account.mustChange); // they just logged in with the temporary password
        if (!firstTime && !users.check(account.name, body.current)) throw new UserError('Your current password is wrong.');
        if (users.check(account.name, String(body.password || ''))) throw new UserError('Pick a new password, not the one you have now.');
        users.setPassword(account.name, String(body.password || ''));
        record(account.name, firstTime ? 'Set own password (replaced the temporary one)' : 'Changed own password');
        endSessionsOf(account.name);
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(hashToken(token), { expiry: Date.now() + SESSION_MS, user: account.name, fp: accountFp(account.name), created: Date.now(), lastSeen: Date.now() });
        saveSessions();
        return send(res, 200, { ok: true, message: 'Password changed. Your other devices are logged out.' }, { 'Set-Cookie': `dash=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}` });
      }
      if (route === '/api/myroblox' && req.method === 'POST') {
        // Proving they own a Roblox account: a code in their Roblox profile, or their Discord /verify link.
        const body = await readJson(req);
        const key = account.name.toLowerCase();
        const step = str(body.step, 10);
        if (step === 'clear') {
          users.setRoblox(account.name, null);
          robloxProofs.delete(key);
          record(account.name, 'Removed own Roblox account');
          return send(res, 200, { ok: true, message: 'Removed. Your announcements show your dashboard username.' });
        }
        if (step === 'discord') {
          const link = account.discordId && ctx.links ? ctx.links.get(account.discordId) : null;
          if (!link) throw new UserError('Your Discord account isn\'t linked yet. Type /verify in the Discord server first, or use the code instead.');
          checkRobloxFree(link.robloxId, account.name, account.discordId);
          users.setRoblox(account.name, { id: link.robloxId, name: link.name });
          record(account.name, 'Linked Roblox account', `${link.name} (from their Discord /verify)`);
          return send(res, 200, { ok: true, message: `Done. You're linked to ${link.name}.` });
        }
        if (step === 'start') {
          const roblox = await robloxAccountFor(body.username);
          if (!roblox) throw new UserError('Type your Roblox username.');
          checkRobloxFree(roblox.id, account.name, account.discordId || null);
          const proof = { id: roblox.id, name: roblox.name, code: makeCode(), expires: Date.now() + 15 * 60_000 };
          robloxProofs.set(key, proof);
          return send(res, 200, { ok: true, name: proof.name, code: proof.code, expires: proof.expires });
        }
        if (step === 'check') {
          const proof = robloxProofs.get(key);
          if (!proof || proof.expires < Date.now()) {
            robloxProofs.delete(key);
            throw new UserError('That code has run out. Start again.');
          }
          proof.tries = (proof.tries || 0) + 1;
          if (proof.tries > 30) {
            robloxProofs.delete(key);
            throw new UserError('Too many tries. Start again.');
          }
          if (!(await codeIsInProfile(ctx, proof.id, proof.code))) throw new UserError(`The code isn't in ${proof.name}'s profile About yet. Check it saved on roblox.com, wait a few seconds, then try again.`);
          checkRobloxFree(proof.id, account.name, account.discordId || null);
          users.setRoblox(account.name, { id: proof.id, name: proof.name });
          robloxProofs.delete(key);
          // Their Discord too, if they came from a Discord invite and haven't used /verify.
          if (account.discordId && ctx.links && !ctx.links.get(account.discordId) && !ctx.links.findByRoblox(proof.id)) ctx.links.set(account.discordId, { robloxId: proof.id, name: proof.name });
          record(account.name, 'Linked Roblox account', `${proof.name} (code in profile)`);
          return send(res, 200, { ok: true, message: `Done. You're linked to ${proof.name}. You can remove the code from your profile now.` });
        }
        throw new UserError('Unknown step.');
      }
      if (route.startsWith('/api/accounts')) {
        if (!can(account, 'accounts')) return send(res, 403, { error: "Your dashboard account can't manage accounts." });
        if (req.method === 'GET') {
          const seen = sessionsSummary();
          return send(res, 200, {
            accounts: users.list().map((a) => {
              // v48: which Discord user is this? Set on the account, or through their linked Roblox account
              const viaRoblox = !a.discordId && a.roblox && ctx.links ? ctx.links.findByRoblox(a.roblox.id) : null;
              return { ...a, devices: (seen[a.name.toLowerCase()] || {}).devices || 0, lastSeen: (seen[a.name.toLowerCase()] || {}).lastSeen || null, twoStep: ctx.security.hasTwoStep(a.name), discordVia: a.discordId ? 'set' : viaRoblox ? 'roblox' : null, discordLinked: a.discordId || viaRoblox || null };
            }),
            rules: require('./features/accessRules').rules(ctx).get(),
            invites: invites.list().map((i) => {
              const l = ctx.links.get(i.discordId);
              return { ...i, verifiedAs: l ? l.name : null };
            }),
            inviteBase: inviteBase(),
            inviteBaseIsLocal: baseIsLocal(),
            inviteBaseFromSettings: Boolean(ctx.config.dashboardUrl),
          });
        }
        const body = await readJson(req);
        const op = str(body.op, 20);
        const target = str(body.name, 40);
        let message;
        if (op === 'add') {
          const given = typeof body.password === 'string' ? body.password : '';
          if (!given) {
            // Temporary password: they must change it when they first log in (runs out after 7 days)
            const temp = makeTempPassword();
            const made = users.add(target, temp, body.perms, account.name, null, null, { temporary: true, require2fa: body.require2fa === true, viewOnly: body.viewOnly === true });
            record(account.name, 'Account added', `${made.name} · ${made.perms.length} permissions · temporary password${made.require2fa ? ' · two-step login required' : ''}`);
            return send(res, 200, { ok: true, message: `Account ${made.name} made. Send them their login details now: the temporary password is only shown this once.`, welcome: { name: made.name, password: temp, link: inviteBase(), linkIsLocal: baseIsLocal(), until: made.tempUntil, require2fa: made.require2fa, group: await groupName().catch(() => '') } });
          }
          const made = users.add(target, given, body.perms, account.name, null, null, { require2fa: body.require2fa === true, viewOnly: body.viewOnly === true });
          message = `Account ${made.name} made with ${made.perms.length} of ${PERMISSIONS.length} permissions${made.require2fa ? ' (two-step login required)' : ''}. Give them the username and password. They link their Roblox account themselves in My account.`;
        } else if (op === 'temppassword') {
          const t = users.setTemporary(target);
          if (account.owner && users.isLocked(t.name)) { users.unlock(t.name); failures.delete(t.name.toLowerCase()); record(account.name, 'Account unlocked', `${t.name} (new temporary password)`); }
          endSessionsOf(t.name, 'Given a new temporary password');
          record(account.name, 'Temporary password made', t.name);
          return send(res, 200, { ok: true, message: `New temporary password made for ${t.name}. They're logged out everywhere. Send them the details now: it's only shown this once.`, welcome: { name: t.name, password: t.password, link: inviteBase(), linkIsLocal: baseIsLocal(), until: t.until, reset: true, require2fa: Boolean((users.get(t.name) || {}).require2fa) && !ctx.security.hasTwoStep(t.name), group: await groupName().catch(() => '') } });
        } else if (op === 'unlock') {
          if (!account.owner) throw new UserError('Only the owner can unlock a locked account.');
          const u = users.unlock(target);
          failures.delete(u.name.toLowerCase());
          record(account.name, 'Account unlocked', u.name);
          return send(res, 200, { ok: true, message: `${u.name} is unlocked and can log in again. If they've forgotten their password, press Reset password too.` });
        } else if (op === 'viewonly') {
          const changed = users.setViewOnly(target, body.on === true);
          endSessionsOf(changed.name, 'Access changed');
          record(account.name, 'View-only account', `${changed.name}: ${changed.viewOnly ? 'view only' : 'normal access'}`);
          return send(res, 200, { ok: true, message: changed.viewOnly ? `${changed.name} can now only look, not change anything. They've been logged out so it takes effect.` : `${changed.name} has their normal access again.` });
        } else if (op === 'require2fa') {
          const changed = users.setRequire2fa(target, body.on === true);
          message = changed.require2fa
            ? `${changed.name} must now use two-step login.${ctx.security.hasTwoStep(changed.name) ? ' They already have it on.' : ' Next time they use the dashboard, they have to set it up before doing anything else.'}`
            : `${changed.name} no longer has to use two-step login.`;
          record(account.name, 'Two-step login requirement', `${changed.name}: ${changed.require2fa ? 'required' : 'not required'}`);
          return send(res, 200, { ok: true, message });
        } else if (op === 'remove') {
          if (users.isOwner(target) || target.toLowerCase() === account.name.toLowerCase()) throw new UserError("You can't remove that account here.");
          const gone = users.remove(target);
          endSessionsOf(gone);
          message = `Account ${gone} removed and logged out.`;
        } else if (op === 'password') {
          const changed = users.setPassword(target, typeof body.password === 'string' ? body.password : '');
          endSessionsOf(changed);
          message = `New password set for ${changed}. They are logged out everywhere.`;
        } else if (op === 'roblox') {
          // Admins can only remove it: people prove their own Roblox account in My account.
          if (!users.get(target)) throw new UserError('There is no account with that name.');
          if (str(body.roblox, 40)) throw new UserError('People link their own Roblox account (in My account), so they have to prove they own it.');
          users.setRoblox(target, null);
          message = `Removed ${users.get(target).name}'s Roblox account. They can link it again in My account.`;
        } else if (op === 'invite') {
          const perms = Array.isArray(body.perms) ? PERMISSIONS.map((p) => p.key).filter((k) => body.perms.includes(k)) : [];
          const member = await findDiscordMember(ctx, client, body.discord);
          const already = users.findByDiscord(member.id);
          if (already) throw new UserError(`${member.user.username} already has a dashboard account (${already.name}).`);
          const discordName = member.user.username;
          const { secret, invite } = invites.create({ discordId: member.id, discordName, perms, preset: str(body.preset, 20) || 'custom', by: account.name });
          const link = `${inviteBase()}/#setup=${secret}`;
          const verifiedLink = ctx.links.get(member.id);
          const delivered = await sendInviteDm(member, { link, groupName: await groupName(), invitedBy: account.name, expires: invite.expires, verifiedAs: verifiedLink ? verifiedLink.name : null, serverName: (member.guild && member.guild.name) || ((client.guilds && client.guilds.cache.get(ctx.config.serverId)) || {}).name || '' });
          const verifyNote = verifiedLink ? ` They're verified as Roblox user ${verifiedLink.name}.` : " They haven't verified with Roblox yet, so they'll need to run /verify in Discord before they can make their account (the message tells them how).";
          record(account.name, 'Invited from Discord', `${discordName} (${member.id}) · ${perms.length} permissions${delivered ? '' : ' · DM failed'}`);
          return send(res, 200, {
            ok: true,
            delivered,
            link,
            message: delivered
              ? `Invite sent to ${discordName} on Discord. Their link works once and runs out in 48 hours.${verifyNote}`
              : `${discordName} has DMs from server members switched off, so the bot couldn't message them. Copy the link below and send it to them yourself.${verifyNote}`,
          });
        } else if (op === 'cancelinvite') {
          const gone = invites.cancel(str(body.id, 20));
          if (!gone) throw new UserError('That invite has already been used, cancelled or run out.');
          message = `Invite for ${gone.discordName} cancelled. Their link no longer works.`;
        } else if (op === 'logoutall') {
          const found = users.get(target);
          if (!found) throw new UserError('There is no account with that name.');
          if (found.name.toLowerCase() === account.name.toLowerCase()) throw new UserError('Use "Log out my other devices" in My account for yourself.');
          endSessionsOf(found.name);
          message = `${found.name} is logged out on every device.`;
        } else if (op === 'discordid') {
          const id = String(body.discordId || '').trim();
          if (id && !/^\d{17,20}$/.test(id)) throw new UserError("That isn't a Discord user ID. In Discord: right-click the person > Copy User ID (turn on Developer Mode first).");
          const changed = users.setDiscord(target, id || null);
          record(account.name, 'Discord account set', `${changed.name}: ${id || 'removed'}`);
          message = id ? `${changed.name}'s staff account is now linked to that Discord account.` : `${changed.name}'s Discord account was removed.`;
        } else if (op === 'menu') {
          const changed = users.setMenu(target, body.pages === null ? null : body.pages);
          record(account.name, 'Short menu', `${changed.name}: ${changed.menu ? `${changed.menu.length} pages` : 'full menu'}`);
          message = changed.menu ? `Saved. ${changed.name}'s menu shows ${changed.menu.length} pages (plus Overview, Search, My account and Help). They can still tap "Show all pages".` : `Saved. ${changed.name} sees the full menu again.`;
        } else if (op === 'welcomeall') {
          if (!account.owner) throw new UserError('Only the owner can do this.');
          const n = users.welcomeEveryone();
          record(account.name, 'Welcome setup', `shown again to ${n} accounts`);
          message = `Done. ${n} staff account${n === 1 ? '' : 's'} will see the "Make it yours" setup the next time they open the dashboard.`;
        } else if (op === 'rules') {
          if (!account.owner) throw new UserError('Only the owner can change this.');
          const AR = require('./features/accessRules');
          const before = AR.rules(ctx).get();
          const r = AR.rules(ctx).set({ discordFollowsTicks: body.discordFollowsTicks === true, showDiscordCommands: body.discordFollowsTicks === true && body.showDiscordCommands === true });
          record(account.name, 'Discord commands', `${r.discordFollowsTicks ? "follow each linked staff member's tick-boxes" : 'use Discord roles again'}${r.showDiscordCommands ? ' (moderation commands shown to everyone)' : ''}`);
          message = r.discordFollowsTicks ? "Saved. Staff linked to Discord now use their own tick-boxes for the bot's Discord commands. Staff who aren't linked still use their roles." : 'Saved. Discord commands use Discord roles again, for everyone.';
          if (r.showDiscordCommands !== before.showDiscordCommands) {
            // Discord decides who sees the commands, so send the list again
            if (ctx.registerCommands) await ctx.registerCommands().catch(() => {});
            message += r.showDiscordCommands ? ' /ban, /kick, /channel and the other Discord commands are now shown to everyone, and the bot checks who can use them.' : ' Discord hides the moderation commands from people without the Discord permission again.';
          }
        } else if (op === 'access') {
          if (target.toLowerCase() === account.name.toLowerCase()) throw new UserError("You can't change your own access. Ask another admin.");
          const disableAt = body.disableAt === undefined ? undefined : body.disableAt === null || body.disableAt === '' ? null : Number(body.disableAt);
          const changed = users.setAccess(target, body.perms, body.enabled !== false, disableAt);
          if (!changed.enabled) endSessionsOf(changed.name);
          const labels = PERMISSIONS.filter((p) => changed.perms.includes(p.key)).map((p) => p.label);
          const until = changed.disableAt ? ` It switches off automatically on ${ukWhen(changed.disableAt)}.` : '';
          message = changed.enabled
            ? `Saved. ${changed.name} has ${changed.perms.length} of ${PERMISSIONS.length} permissions.${until}`
            : `Saved. ${changed.name} is switched off and logged out.`;
          record(account.name, 'Changed access', `${changed.name}: ${changed.enabled ? `${changed.perms.length} permissions${changed.disableAt ? `, switches off ${ukWhen(changed.disableAt)}` : ''}` : 'switched off'}`);
          return send(res, 200, { ok: true, message });
        } else {
          throw new UserError('Unknown request.');
        }
        record(account.name, 'Staff accounts', message);
        return send(res, 200, { ok: true, message });
      }
      if (route === '/api/mysessions' && req.method === 'GET') {
        const mine = [...sessions.entries()].filter(([, x]) => x.user.toLowerCase() === account.name.toLowerCase());
        return send(res, 200, { devices: mine.length, others: mine.filter(([k]) => k !== session.key).length });
      }
      if (route === '/api/logoutothers' && req.method === 'POST') {
        let n = 0;
        for (const [k, x] of sessions) {
          if (k !== session.key && x.user.toLowerCase() === account.name.toLowerCase()) {
            sessions.delete(k);
            n += 1;
          }
        }
        saveSessions();
        record(account.name, 'Logged out other devices', `${n} device${n === 1 ? '' : 's'}`);
        return send(res, 200, { ok: true, message: n ? `Logged out ${n} other device${n === 1 ? '' : 's'}.` : 'You were not logged in anywhere else.' });
      }
      if (route === '/api/stats' && req.method === 'GET') {
        const [s, waiting] = await Promise.all([stats(ctx, client, startedAt), quizWaitingCount()]);
        return send(res, 200, { ...s, quizWaiting: waiting, watchlist: ctx.watchlist.size, booked: ctx.schedule.items.length });
      }
      if (route === '/api/quiz' && req.method === 'GET') {
        if (!can(account, 'quiz') && !can(account, 'ranks') && !can(account, 'lists')) return send(res, 403, { error: "Your dashboard account can't see the Quiz Centre page." });
        const page = await quizPage(ctx);
        quizWaiting = { at: Date.now(), value: page.pending.length };
        return send(res, 200, page);
      }
      if (route === '/api/quizplayer' && req.method === 'GET') {
        if (!can(account, 'quiz') && !can(account, 'ranks') && !can(account, 'lists')) return send(res, 403, { error: "Your dashboard account can't see the Quiz Centre page." });
        const user = await findUser(ctx, requireText(url.searchParams.get('q'), 'a Roblox username', 40));
        return send(res, 200, { user: { id: user.id, name: user.name, displayName: user.displayName }, quiz: await quizFor(ctx, user.id) });
      }
      if (route === '/api/sessions' && req.method === 'GET') {
        if (!can(account, 'host') && !can(account, 'lists')) return send(res, 403, { error: "Your dashboard account can't see sessions." });
        return send(res, 200, {
          booked: ctx.schedule.upcoming().map((b) => bookedRow(b, ctx.schedule)),
          rules: ctx.schedule.rules.map(ruleRow),
          reminderMinutes: REMINDER_MINUTES,
          running: ctx.sessionLog.running().map(runningRow),
          reminderChannel: Boolean(ctx.config.sessionReminderChannelId),
          recent: ctx.sessionLog.recent(25).map((x) => ({ id: x.id, type: x.type, label: (SESSION_TYPES[x.type] || {}).label || x.type, host: x.host.name, hostId: x.host.id || null, by: x.by || '', note: x.note || '', at: x.at, startsAt: x.startsAt, endedAt: x.endedAt, source: x.source || '' })),
          top: ctx.sessionLog.topHosts(30),
          open: Object.keys(SESSION_TYPES).filter((t) => ctx.sessionLog.openSession(t)),
        });
      }
      if (route === '/api/live' && req.method === 'GET') {
        let fresh = false;
        if (url.searchParams.get('fresh') === '1' && Date.now() - lastLiveRefresh > 10_000) {
          fresh = true;
          lastLiveRefresh = Date.now();
        }
        return send(res, 200, await liveServers(ctx, { fresh }));
      }
      if (route === '/api/addons') {
        if (!can(account, 'accounts')) return send(res, 403, { error: "Only admins (people who manage staff accounts) can change add-ons." });
        const main = sGuildId === String(ctx.config.serverId);
        if (req.method === 'POST') {
          const body = await readJson(req);
          const name = String(body.name || '');
          const before = sctx.addons.enabled(name);
          const r = sctx.addons.update(name, { enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined, settings: body.settings });
          const def = ADDONS[name];
          let note = '';
          if (r.enabled !== before && def.commands.length && ctx.registerCommands) {
            await ctx.registerCommands(sGuildId).catch(() => {});
            note = r.enabled ? ` ${def.commands.map((c) => `/${c}`).join(', ')} now ${def.commands.length === 1 ? 'shows' : 'show'} in Discord.` : ` ${def.commands.map((c) => `/${c}`).join(', ')} ${def.commands.length === 1 ? 'is' : 'are'} hidden in Discord.`;
          }
          const intents = ctx.intents || {};
          if (r.enabled && (((name === 'welcome' || name === 'altcheck') && !intents.members) || (name === 'tickets' && !intents.content))) {
            note += ` Restart the bot to finish turning this on${name !== 'tickets' ? ', after switching on Server Members Intent in the Discord Developer Portal' : ' (and switch on Message Content Intent in the Discord Developer Portal so ticket copies include the messages)'}.`;
          }
          const where = main ? '' : ` (${serverName(sGuildId)})`;
          record(account.name, `Add-on ${r.enabled !== before ? (r.enabled ? 'turned on' : 'turned off') : 'settings saved'}`, `${def.title}${where}`);
          return send(res, 200, { ok: true, message: `${def.title}${where}: ${r.enabled !== before ? (r.enabled ? 'turned on' : 'turned off') : 'settings saved'}.${note}`, enabled: r.enabled, settings: r.settings });
        }
        const guild = client && client.guilds ? client.guilds.cache.get(sGuildId) : null;
        const channels = guild ? [...guild.channels.cache.values()].filter((c) => c.type === 0 || c.type === 5).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name })) : [];
        const categories = guild ? [...guild.channels.cache.values()].filter((c) => c.type === 4).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name })) : [];
        const roles = guild ? [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name })) : [];
        const groupRoles = await ctx.roblox.getRoles().then((list) => list.filter((r) => r.rank > 0).map((r) => ({ rank: r.rank, name: r.name })), () => []);
        const backups = require('./addons/backups').listBackups().slice(0, 5);
        return send(res, 200, {
          server: { id: sGuildId, name: guild ? guild.name : serverName(sGuildId), main },
          // Shared add-ons only show (and change) with the main server picked.
          addons: Object.entries(ADDONS).filter(([, d]) => main || !d.shared).map(([name, d]) => ({ name, title: d.title, about: d.about, needs: d.needs, builtIn: Boolean(d.builtIn), commands: d.commands, fields: d.fields, enabled: sctx.addons.enabled(name), settings: sctx.addons.settings(name) })),
          shared: main ? [] : Object.values(ADDONS).filter((d) => d.shared).map((d) => d.title),
          channels, categories, roles, groupRoles, backups,
          serverSettings: main ? { ...require('./servers').mainSettings(ctx), fromFile: !ctx.servers.hasMain(sGuildId) } : ctx.servers.get(sGuildId),
          canEditServer: Boolean(account.owner),
          health: ctx.addonState.get('health', null),
          intents: ctx.intents || null,
        });
      }
      if (route === '/api/servers') {
        // Turning extra Discord servers on and off, and their roles and channels.
        if (!can(account, 'accounts')) return send(res, 403, { error: 'Only admins (people who manage staff accounts) can change servers.' });
        if (req.method === 'POST') {
          const body = await readJson(req);
          const id = str(body.id, 25);
          if (id === String(ctx.config.serverId)) {
            // The main server's roles and channels (owner only). settings.txt gives the starting values.
            if (!account.owner) throw new UserError('Only the owner account can change who can use the bot and where it posts.');
            const name = serverName(id);
            if (body.op === 'resetmain') {
              ctx.servers.resetMain(id);
              require('./servers').applyMainSettings(ctx);
              record(account.name, 'Server settings reset to settings.txt', name);
              return send(res, 200, { ok: true, message: `${name} uses the roles and channels from settings.txt again.` });
            }
            if (body.op !== 'settings') throw new UserError('That is your main server (DISCORD_SERVER_ID in settings.txt).');
            const settings = { ...require('./servers').mainSettings(ctx), ...(body.settings || {}) };
            ctx.servers.update(id, settings, { main: true });
            require('./servers').applyMainSettings(ctx);
            record(account.name, 'Server settings saved', name);
            return send(res, 200, { ok: true, message: `Saved the roles and channels for ${name}. They're used straight away (settings.txt is no longer used for these).` });
          }
          const guild = client && client.guilds ? client.guilds.cache.get(id) : null;
          if (body.op === 'enable') {
            if (!guild) throw new UserError("The bot isn't in that server. Add it with the link first.");
            if (body.enabled !== true && (ctx.config.extraServerIds || []).includes(id)) throw new UserError(`${guild.name} is in EXTRA_SERVER_IDS in settings.txt, so it's always on. Take it out of that line (System > Settings) to switch it off.`);
            ctx.servers.setEnabled(id, body.enabled === true, guild.name);
            if (ctx.registerCommands) await ctx.registerCommands(id).catch(() => {});
            record(account.name, body.enabled === true ? 'Server switched on' : 'Server switched off', guild.name);
            return send(res, 200, { ok: true, message: body.enabled === true ? `${guild.name} is switched on. Pick it at the top of the menu to set it up. Slash commands now work there.` : `${guild.name} is switched off. The bot's commands were removed from it.` });
          }
          if (body.op === 'settings') {
            if (!account.owner) throw new UserError('Only the owner account can change who can use the bot and where it posts.');
            ctx.servers.update(id, body.settings || {});
            record(account.name, 'Server settings saved', guild ? guild.name : id);
            return send(res, 200, { ok: true, message: `Saved the roles and channels for ${guild ? guild.name : 'that server'}.` });
          }
          throw new UserError('Unknown change.');
        }
        const fromFile = ctx.config.extraServerIds || [];
        const list = client && client.guilds ? [...client.guilds.cache.values()].map((g) => ({ id: g.id, name: g.name, members: g.memberCount ?? null, main: g.id === String(ctx.config.serverId), enabled: g.id === String(ctx.config.serverId) || ctx.servers.isEnabled(g.id), fromSettings: fromFile.includes(g.id) })) : [];
        list.sort((a, b) => Number(b.main) - Number(a.main) || a.name.localeCompare(b.name));
        let inviteUrl = null;
        try {
          const { OAuth2Scopes } = require('discord.js');
          if (client && typeof client.generateInvite === 'function') inviteUrl = client.generateInvite({ scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands], permissions: require('./index').BOT_PERMISSIONS });
        } catch {
          inviteUrl = null;
        }
        return send(res, 200, { servers: list, inviteUrl });
      }
      if (route === '/api/staffactivity' && req.method === 'GET') {
        if (!can(account, 'lists') && !can(account, 'host') && !can(account, 'ranks')) return send(res, 403, { error: "Your dashboard account can't see staff activity." });
        const out = { attendance: ctx.addons.enabled('attendance'), loa: sctx.addons.enabled('loa'), report: null, leave: ctx.loa.list().filter(inServer).slice(0, 60).map(loaMod.loaRow), sessions: [], server: serverName(sGuildId) };
        if (out.attendance) {
          out.report = await require('./addons/attendance').weeklyReport(ctx).catch((err) => ({ error: plain(err.message), rows: [] }));
          const minM = ctx.addons.settings('attendance').minMinutes;
          out.sessions = ctx.sessionLog.recent(15).map((x) => ({ id: x.id, label: (SESSION_TYPES[x.type] || {}).label || x.type, host: x.host.name, at: x.startsAt || x.at, endedAt: x.endedAt, attended: require('./addons/attendance').attendees(x, minM).map((a) => ({ id: a.id, name: a.name, minutes: Math.round(a.minutes) })) }));
        }
        return send(res, 200, out);
      }
      if (route === '/api/applications' && req.method === 'GET') {
        if (!can(account, 'lists') && !can(account, 'ranks')) return send(res, 403, { error: "Your dashboard account can't see applications." });
        return send(res, 200, {
          applications: ctx.applications.list().filter(inServer).slice(0, 60).map(appsMod.appRow),
          tickets: ctx.tickets.list().filter(inServer).slice(0, 60).map(ticketsMod.ticketRow),
          serverId: sGuildId,
          server: serverName(sGuildId),
          on: { applications: sctx.addons.enabled('applications'), tickets: sctx.addons.enabled('tickets') },
        });
      }
      if (route === '/api/watchlist' && req.method === 'GET') {
        if (!can(account, 'strikes') && !can(account, 'lists')) return send(res, 403, { error: "Your dashboard account can't see the watchlist." });
        return send(res, 200, { rows: ctx.watchlist.list().map((w) => ({ id: w.userId, name: w.name, reason: w.reason || '', by: w.by || '', at: w.at || null })) });
      }
      if (route === '/api/group' && req.method === 'GET') return send(res, 200, await groupDetails(ctx));
      if (route === '/api/games' && req.method === 'GET') return send(res, 200, await gamesDetails(ctx));
      if (route === '/api/discord' && req.method === 'GET') {
        if (!can(account, 'announce') && !can(account, 'discordtools')) return send(res, 403, { error: "Your dashboard account can't use the Discord tools." });
        // Announcements can go to any of our servers (main, HR...), picked on the Announcements page.
        const ourIds = require('./servers').ourServerIds(ctx);
        const serverList = ourIds.map((id) => ({ id, name: ((client && client.guilds && client.guilds.cache.get(id)) || {}).name || ctx.servers && ctx.servers.get(id).name || 'Discord server', main: id === String(ctx.config.serverId) })).filter((x) => x.main || (client && client.guilds && client.guilds.cache.has(x.id)));
        const wanted = str(url.searchParams.get('server'), 25);
        const useCtx = wanted && isOurServer(ctx, wanted) ? scopeCtx(ctx, wanted) : sctx;
        return send(res, 200, { ...(await discordDetails(useCtx, client)), serverId: String(useCtx.config.serverId), servers: serverList });
      }
      if (route === '/api/activity' && req.method === 'GET') {
        if (!can(account, 'accounts')) return send(res, 403, { error: 'Only people who manage staff accounts can see dashboard activity.' });
        const who = str(url.searchParams.get('who'), 40).toLowerCase();
        const rows = activity.filter((a) => !who || a.who.toLowerCase() === who).slice(-150).reverse().map((a) => (account.owner || !a.content ? a : { ...a, content: undefined }));
        return send(res, 200, { rows });
      }
      // Owner tools (owner only): panic button, backups, status page and uptime addresses, who's online
      if (route === '/api/owner' && (req.method === 'GET' || req.method === 'POST')) {
        if (!account.owner) return send(res, 403, { error: 'Only the owner account can do that.' });
        const more = require('./more');
        const bk = require('./addons/backups');
        const base = String(ctx.config.dashboardUrl || '').replace(/\/+$/, '');
        if (req.method === 'GET') {
          const summary = sessionsSummary();
          const online = users.list().map((a) => ({ name: a.name, lastSeen: (summary[a.name.toLowerCase()] || {}).lastSeen || null, devices: (summary[a.name.toLowerCase()] || {}).devices || 0 })).filter((a) => a.lastSeen).sort((x, y) => y.lastSeen - x.lastSeen);
          return send(res, 200, {
            panic: more.ms(ctx).panic,
            backups: bk.listBackups().slice(0, 14),
            statusUrl: ctx.addons.enabled('statuspage') ? `${base || ''}/status` : null,
            healthUrl: `${base || ''}/health/${more.ms(ctx).token()}`,
            hasBase: Boolean(base),
            online,
          });
        }
        const body = await readJson(req);
        const op = str(body.op, 20);
        if (op === 'panic') {
          const on = body.on === true;
          await more.guard.setPanic(ctx, client, on, { by: account.name, reason: str(body.reason, 200) });
          record(account.name, on ? 'Panic button pressed' : 'Panic button turned off', str(body.reason, 200));
          return send(res, 200, { ok: true, message: on ? 'Panic button on. Everyone else is logged out and ranking is paused.' : 'Panic button off. Everything works normally again.' });
        }
        if (op === 'newhealth') {
          more.ms(ctx).heartbeat.token = '';
          more.ms(ctx).token();
          return send(res, 200, { ok: true, message: 'New uptime address made. Update it in your uptime checker.' });
        }
        if (op === 'checkbackup') {
          const name = str(body.name, 60);
          if (!bk.listBackups().some((b) => (b.name || b) === name)) return send(res, 400, { error: 'Pick a backup from the list.' });
          const r = bk.checkBackup(name);
          return send(res, 200, { ok: true, good: r.ok, message: bk.describeCheck(r) });
        }
        if (op === 'restore') {
          const name = str(body.name, 40);
          if (!bk.listBackups().some((b) => (b.name || b) === name)) return send(res, 400, { error: 'Pick a backup from the list.' });
          const made = bk.restoreBackup(name);
          record(account.name, 'Backup restored', `${name} (a copy of the data from before was saved as ${made})`);
          const how = require('./big/ops').restartSoon(600);
          send(res, 200, { ok: true, message: `Restored. ${how} Refresh this page in about a minute.` });
          return undefined;
        }
        return send(res, 400, { error: 'Unknown request.' });
      }
      // Home screen picture (owner only): POST the picture itself, or DELETE to go back to the group icon
      if (route === '/api/appicon' && (req.method === 'POST' || req.method === 'DELETE' || req.method === 'GET')) {
        const appIcon = require('./appIcon');
        if (req.method === 'GET') { const c = appIcon.current(); return send(res, 200, { source: c ? c.source : 'builtin' }); }
        if (!account.owner) return send(res, 403, { error: 'Only the owner account can change the home screen picture.' });
        if (req.method === 'DELETE') {
          appIcon.reset();
          record(account.name, 'Home screen picture reset', 'Back to the group icon');
          return send(res, 200, { ok: true, message: 'Back to the group icon.' });
        }
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => {
            size += c.length;
            if (size > appIcon.MAX) { reject(new UserError('That picture is too big. Use one under 3 MB.')); req.destroy(); } else chunks.push(c);
          });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        appIcon.save(buf);
        record(account.name, 'Home screen picture changed', `${Math.round(buf.length / 1024)} KB`);
        return send(res, 200, { ok: true, message: 'Saved. Now remove the old home screen bookmark and add it again to see the new picture.' });
      }
      // Profile pictures (v37): upload your own; shown to everyone logged in
      if (route === '/api/qrlogin/approve' && req.method === 'POST') {
        const body = await readJson(req);
        const wantCode = str(body.code, 10).replace(/\s/g, '');
        let q = body.id ? qrLogins.get(str(body.id, 30)) : null;
        if (!q && !body.id && /^\d{3}-?\d{3}$/.test(wantCode)) {
          const norm = wantCode.replace('-', '');
          q = [...qrLogins.values()].find((x) => x.code.replace('-', '') === norm && Date.now() - x.created <= QR_MS && !x.approvedBy) || null;
        }
        if (!q || Date.now() - q.created > QR_MS) return send(res, 410, { error: 'That login code has run out or is wrong. Make a new one on the other device.' });
        if (body.look === true) return send(res, 200, { code: q.code, device: q.device });
        if (q.approvedBy) return send(res, 409, { error: 'That code has already been used.' });
        if (wantCode.replace('-', '') !== q.code.replace('-', '')) return send(res, 400, { error: "The numbers don't match. Check the other screen." });
        if (users.isLocked(account.name)) return send(res, 403, { error: LOCKED_MESSAGE() });
        q.approvedBy = account.name;
        record(account.name, 'Logged in another device', q.device);
        return send(res, 200, { ok: true, message: `Logged in on ${q.device}. It opens in a few seconds.` });
      }
      // One-tap bot updates: the zip is sent as raw bytes (owner only, with the owner password)
      if (route === '/api/botupdate' && req.method === 'POST') {
        if (!account.owner) return send(res, 403, { error: 'Only the owner can update the bot.' });
        const ops = require('./big/ops');
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => {
            size += c.length;
            if (size > 60 * 1024 * 1024) { reject(new UserError('That file is too big for a bot update.')); req.destroy(); } else chunks.push(c);
          });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        const info = ops.inspectUpdate(buf);
        const step = String(req.headers['x-update-step'] || 'check');
        if (step === 'check') {
          return send(res, 200, { version: info.version, older: info.older, currentVersion: info.currentVersion, dashboardVersion: info.dashboardVersion, files: info.fileCount, needsInstall: info.needsInstall });
        }
        if (!users.check(account.name, decodeURIComponent(String(req.headers['x-confirm-password'] || '')))) return send(res, 403, { error: "That password isn't right." });
        const copy = ops.applyUpdate(info);
        record(account.name, 'Updated the bot', `${info.currentVersion || '?'} → ${info.version || '?'} (${info.fileCount} files, old version saved as ${copy})`);
        let note = '';
        if (info.needsInstall) {
          const r = await ops.npmInstall();
          note = r.ok ? ' New packages were installed.' : ` Installing new packages didn't work, so open Terminal in the bot folder and type npm install. (${r.output.slice(-300)})`;
        }
        const how = ops.restartSoon(1500, { from: info.currentVersion, to: info.version, copy });
        return send(res, 200, { ok: true, version: info.version, message: `Updated to ${info.version || 'the new version'}.${note} ${how} This page reconnects by itself. If the new version can't start, the bot goes back to ${info.currentVersion || 'the old version'} by itself.` });
      }
      // v47: publish a place file (.rbxl/.rbxlx saved from Studio) to one of the games, from the dashboard
      if (route === '/api/placepublish') {
        if (!account.owner) return send(res, 403, { error: 'Only the owner can publish game updates.' });
        const games = [];
        for (const id of [ctx.config.universeId, ...(ctx.config.gameUniverseIds || []), ctx.config.trainingUniverseId, ctx.config.quizUniverseId].map((x) => String(x || '')).filter((x) => /^\d+$/.test(x))) {
          if (!games.some((g) => g.universeId === id)) games.push({ universeId: id });
        }
        if (req.method === 'GET') {
          for (const g of games) {
            const info = await ctx.roblox.getGame(g.universeId).catch(() => null);
            g.name = info ? info.name : `Game ${g.universeId}`;
            g.rootPlaceId = info && info.rootPlaceId ? String(info.rootPlaceId) : '';
            g.restart = g.universeId === String(ctx.config.universeId) ? 'main' : (ctx.config.gameUniverseIds || []).map(String).includes(g.universeId) ? g.universeId : '';
          }
          return send(res, 200, { games, apiKey: Boolean(ctx.config.apiKey) });
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'Use the form.' });
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => {
            size += c.length;
            if (size > 100 * 1024 * 1024) { reject(new UserError('That place file is over 100 MB, which is the most Roblox accepts this way. Publish it from Studio instead.')); req.destroy(); } else chunks.push(c);
          });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        if (!ctx.config.apiKey) throw new UserError('Fill in ROBLOX_API_KEY in settings.txt (System > Settings) first.');
        if (!users.check(account.name, decodeURIComponent(String(req.headers['x-confirm-password'] || '')))) return send(res, 403, { error: "That password isn't right." });
        const universeId = String(req.headers['x-universe'] || '');
        const placeId = String(req.headers['x-place'] || '').trim();
        const publish = String(req.headers['x-publish'] || '1') !== '0';
        const fileName = decodeURIComponent(String(req.headers['x-file-name'] || 'place file')).replace(/[^\w .()-]/g, '').slice(0, 80) || 'place file';
        if (!games.some((g) => g.universeId === universeId)) throw new UserError('Pick one of your games.');
        if (!/^\d{3,20}$/.test(placeId)) throw new UserError('Type the Place ID (the number in the game\'s web address).');
        const version = await ctx.cloud.publishPlace(universeId, placeId, buf, { publish });
        const gameInfo = await ctx.roblox.getGame(universeId).catch(() => null);
        const gameName = gameInfo ? gameInfo.name : `game ${universeId}`;
        const mb = (buf.length / 1048576).toFixed(1);
        record(account.name, publish ? 'Published a game update' : 'Saved a game version', `${gameName} · place ${placeId} · version ${version ?? '?'} · ${fileName} (${mb} MB)`);
        await postLog(client, ctx.config, buildLogEmbed({ action: publish ? 'Roblox game: new version published' : 'Roblox game: new version saved (not published)', target: `${gameName}\nPlace ${placeId}`, by: `${account.name}`, details: `Version ${version ?? '?'} · ${fileName} (${mb} MB)`, color: COLORS.info }));
        return send(res, 200, { ok: true, version, publish, message: publish ? `Published ${gameName} (version ${version ?? '?'}). New servers start with it straight away. Players already in a server keep the old version until that server closes or you restart the servers.` : `Saved as version ${version ?? '?'} of ${gameName}, without publishing it. Players won't see it until it's published (in Studio, or here with "Publish" ticked).` });
      }
      // Evidence pictures for a player's record
      if (route === '/api/evidence' && req.method === 'POST') {
        if (!can(account, 'strikes') && !can(account, 'gameban') && !can(account, 'groupban')) return send(res, 403, { error: "Your dashboard account doesn't have permission to do that. Ask an admin." });
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => {
            size += c.length;
            if (size > 8 * 1024 * 1024) { reject(new UserError('That picture is over 8 MB.')); req.destroy(); } else chunks.push(c);
          });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        const userId = String(req.headers['x-user-id'] || '');
        const note = decodeURIComponent(String(req.headers['x-note'] || '')).slice(0, 300);
        const name = decodeURIComponent(String(req.headers['x-user-name'] || '')).slice(0, 20);
        require('./big/features').saveEvidence(ctx, userId, name, buf, { note, by: account.name });
        record(account.name, 'Added evidence', `@${name || userId}${note ? `: ${note}` : ''}`);
        return send(res, 200, { ok: true, message: 'Picture saved to their record.' });
      }
      if (route.startsWith('/api/evidence/') && req.method === 'GET') {
        if (!can(account, 'lists') && !can(account, 'strikes') && !can(account, 'gameban')) return send(res, 403, { error: 'Not allowed.' });
        const f = require('./big/features').evidenceFile(ctx, decodeURIComponent(route.slice(14)));
        if (!f) return send(res, 404, { error: 'Not found' });
        return send(res, 200, fs.readFileSync(f.file), { 'Content-Type': f.type, 'Cache-Control': 'private, max-age=86400' });
      }
      if (route === '/api/myavatar' && req.method === 'POST') {
        const av = require('./dash/avatars');
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => {
            size += c.length;
            if (size > av.MAX) { reject(new UserError('That picture is too big.')); req.destroy(); } else chunks.push(c);
          });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        av.save(account.name, buf);
        extras.setPrefs(account.name, { avatar: 'upload' });
        record(account.name, 'Changed profile picture', `${Math.round(buf.length / 1024)} KB`);
        return send(res, 200, { ok: true, message: 'Picture saved.' });
      }
      if (route.startsWith('/api/avatar/') && req.method === 'GET') {
        const f = require('./dash/avatars').fileOf(decodeURIComponent(route.slice(12)));
        if (!f) return send(res, 404, { error: 'Not found' });
        return send(res, 200, fs.readFileSync(f.file), { 'Content-Type': f.type, 'Cache-Control': 'private, max-age=86400' });
      }
      // Admin log: everything every account has done (the owner account only)
      if ((route === '/api/adminlog' || route === '/api/adminlog.csv') && req.method === 'GET') {
        if (!account.owner) return send(res, 403, { error: 'Only the owner account can see the admin log.' });
        const p = Object.fromEntries(['who', 'kind', 'what', 'q', 'from', 'to', 'tfrom', 'tto', 'before'].map((k) => [k, str(url.searchParams.get(k), 80)]));
        p.failed = url.searchParams.get('failed') === '1';
        const rows = adminLog.filter(activity, p).reverse(); // newest first
        if (route === '/api/adminlog.csv') {
          return send(res, 200, adminLog.csv(rows), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="admin-log-${new Date().toISOString().slice(0, 10)}.csv"` });
        }
        const accounts = users.list().map((a) => ({ ...a, owner: users.isOwner(a.name) }));
        const proper = new Map(accounts.map((a) => [a.name.toLowerCase(), a.name])); // "jake" typed at login -> "Jake"
        const page = rows.slice(0, 100).map((a) => ({ ...a, who: proper.get(a.who.toLowerCase()) || a.who, kind: a.kind || adminLog.kindOf(a.what) }));
        return send(res, 200, { rows: page, total: rows.length, more: rows.length > 100, kinds: adminLog.KINDS, accounts: adminLog.summary(activity, accounts), actions: adminLog.actions(activity), keepDays: adminLog.KEEP_DAYS });
      }
      if (route === '/api/export/all.zip' && req.method === 'GET') {
        if (!account.owner) return send(res, 403, { error: 'Only the owner account can export everything.' });
        record(account.name, 'Exported everything', 'Zip download');
        const zip = require('./dash/export').buildExport(ctx, { adminLogCsv: adminLog.csv(adminLog.filter(activity, {}).reverse()), historyCsv: historyCsv(ctx), extras, signins });
        return send(res, 200, zip, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="admin-bot-export-${new Date().toISOString().slice(0, 10)}.zip"` });
      }
      if (route === '/api/export/history.csv' && req.method === 'GET') {
        if (!can(account, 'lists')) return send(res, 403, { error: "Your dashboard account can't export records." });
        record(account.name, 'Exported history', 'CSV download');
        return send(res, 200, historyCsv(ctx), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="moderation-history-${new Date().toISOString().slice(0, 10)}.csv"` });
      }
      const listType = str(url.searchParams.get('type'), 20);
      const listAllowed = can(account, 'lists') || (listType === 'joinrequests' && (can(account, 'joinrequests') || can(account, 'bulk')));
      if (route === '/api/list' && req.method === 'GET' && !listAllowed) return send(res, 403, { error: "Your dashboard account can't see lists. Ask an admin." });
      if (route === '/api/list' && req.method === 'GET') {
        const type = str(url.searchParams.get('type'), 20);
        const extra = await moreLists(ctx, client, type, url.searchParams);
        return send(res, 200, extra || (await list(ctx, type, url.searchParams)));
      }
      if (route === '/api/lookup' && req.method === 'GET') return send(res, 200, await lookup(ctx, url.searchParams.get('q')));
      if (route === '/api/action' && req.method === 'POST') {
        const body = await readJson(req);
        const what = ACTION_LABELS[str(body.action, 40)] || 'Unknown action';
        const target = str(body.user, 40);
        const startedAt = Date.now();
        try {
          if (body.action === 'bulkban' || body.action === 'bulkunban') throw new UserError('Use the Bulk bans box for that.'); // it has its own checks (/api/mod/bulkban)
          // Two-person approval add-on: big actions wait for a second person
          const neededPerm = ACTION_PERMISSION[str(body.action, 40)];
          delete body.approvedBy; // only the Approvals page sets this
          if (ctx.addons && ctx.addons.enabled('twoperson') && (!neededPerm || can(account, neededPerm))) {
            const plusSafety = require('./plus/safety');
            let rankOf = null;
            if (body.action === 'setrank' && Number(ctx.addons.settings('twoperson').minRank) > 0) {
              const role = (await ctx.roblox.getRoles().catch(() => [])).find((r) => String(r.id) === String(body.roleId));
              rankOf = role ? role.rank : null;
            }
            if (plusSafety.needsSecond(ctx, account, body, rankOf)) {
              const why = str(body.reason, 200);
              const summary = `${what}${target ? `: ${target}` : ''}${body.action === 'bulkrank' ? ` (${String(body.users || '').split(/\s+/).filter(Boolean).length} players)` : ''}${why ? ` · Reason: ${why}` : ''}`;
              plusSafety.requestApproval(ctx, account, body, summary, neededPerm || 'accounts');
              record(account.name, 'Asked for approval', summary);
              return send(res, 200, { ok: true, waiting: true, message: `This needs a second person to approve it. It's waiting on the Approvals page (it runs out in 24 hours).` });
            }
          }
          const onServer = SERVER_ACTIONS.has(String(body.action));
          // Announcements page: post in whichever of our Discord servers was picked there
          const annServer = ['discordannounce', 'discordpost'].includes(String(body.action)) ? str(body.serverId, 25) : '';
          if (annServer && !isOurServer(ctx, annServer)) throw new UserError("That Discord server isn't one of yours.");
          const actCtx = annServer ? scopeCtx(ctx, annServer) : onServer ? sctx : ctx;
          const serverName = onServer && client && client.guilds ? ((client.guilds.cache.get(String(annServer || sGuildId || ctx.config.serverId)) || {}).name || '') : '';
          const message = await runAction(actCtx, client, body, account);
          const why = str(body.reason, 200);
          record(account.name, what, `${message}${why && !String(message).includes(why) ? ` · Reason: ${why}` : ''}`, true, serverName, sentWords(body));
          const u = ctx.undo.latest(account.name, startedAt);
          return send(res, 200, { ok: true, message, undo: u ? { id: u.id, label: u.label } : null });
        } catch (err) {
          const why = str(body.reason, 200);
          if (err instanceof UserError || err instanceof RobloxError) record(account.name, what, `${target ? `${target}: ` : ''}${plain(err.message)}${why ? ` · Reason: ${why}` : ''}`, false, '', sentWords(body));
          throw err;
        }
      }
      const extra = await extraRoutes({ route, req, res, url, account, session, sctx, sGuildId, inServer });
      if (extra !== undefined) return extra;
      return send(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof UserError || err instanceof RobloxError) return send(res, 400, { error: plain(err.message) });
      if (err instanceof URIError) return send(res, 400, { error: "That request wasn't written properly. Refresh the page and try again." }); // v52.2
      const plainDiscord = require('./errors').plainDiscordError(err);
      if (plainDiscord) { log.warn(`[dashboard] ${err.message}`); return send(res, 400, { error: plainDiscord }); }
      log.error('[dashboard]', err);
      return send(res, 500, { error: 'Something went wrong. The details are in the bot window.' });
    }
  });

  server.on('error', (err) => {
    log.error(`Dashboard: couldn't start on port ${ctx.config.dashboardPort} (${err.code === 'EADDRINUSE' ? 'something else is using that port; set DASHBOARD_PORT to another number' : err.message}).`);
  });
  server.listen(ctx.config.dashboardPort, host, () => {
    const port = server.address().port;
    autoBase = `http://localhost:${port}`;
    log.log(`Dashboard: open http://localhost:${port} in a browser on this computer. Owner login: ${users.ownerName}`);
    if (host === '0.0.0.0') {
      const addresses = [];
      for (const [name, list] of Object.entries(os.networkInterfaces())) {
        for (const a of list || []) {
          if (a.family !== 'IPv4' && a.family !== 4) continue;
          if (a.internal) continue;
          const tailscale = a.address.startsWith('100.') || /tailscale|utun/i.test(name);
          addresses.push(`http://${a.address}:${port}${tailscale ? '   (Tailscale - works anywhere your phone has Tailscale on)' : '   (same Wi-Fi only)'}`);
        }
      }
      const ips = addresses.map((a) => a.split(' ')[0]);
      autoBase = ips.find((a) => /^http:\/\/100\./.test(a)) || ips[0] || autoBase;
      if (addresses.length) log.log(`Dashboard: on your phone, open one of these:\n  ${addresses.join('\n  ')}`);
      else log.log('Dashboard: no network address found. Is this computer connected to Wi-Fi or Ethernet?');
    }
  });
  // Accounts with a time limit: switch them off and log them out when the time comes.
  const expireAccounts = (now = Date.now()) => {
    for (const name of users.disableExpired(now)) {
      endSessionsOf(name);
      record('Automatic', 'Account switched off', `${name}: its time limit was reached`);
      log.log(`Dashboard: ${name}'s account reached its time limit and was switched off.`);
    }
  };
  expireAccounts();
  featureTimers.push(require('./features').every(30_000, 'account time limits', () => expireAccounts(), false));
  server.expireAccounts = expireAccounts; // for tests
  server.on('close', () => {
    for (const t of featureTimers) clearInterval(t);
  });
  return server;
}

module.exports = { startDashboard, runAction, overview, lookup, list, plain };
