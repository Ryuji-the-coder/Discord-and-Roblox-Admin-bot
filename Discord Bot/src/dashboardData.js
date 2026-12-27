'use strict';

/**
 * Read-only data for the dashboard's sections (Overview, Group, Game, Discord,
 * Moderation, Cafe points, Logs). Everything here only reads; changes go
 * through runAction in dashboard.js so they are checked and logged.
 */

const { ChannelType } = require('discord.js');
const { UserError } = require('./errors');
const { ladder } = require('./ranks');
const { POINTS_STORE, DATA_STORE: CLAIMS_STORE } = require('./rankclaims');

const DAY = 86_400_000;
const nameOf = (u) => (u && (u.username || u.name)) || 'Unknown';

/** A small time-based cache so busy pages don't hammer Roblox. */
function cached(store, key, ms, load) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = Promise.resolve().then(load);
  store.set(key, { at: Date.now(), value });
  value.catch(() => store.delete(key));
  return value;
}
const cache = new Map();

function allHistory(ctx) {
  const rows = [];
  for (const [userId, list] of Object.entries(ctx.history.data)) {
    for (const e of list) rows.push({ userId, name: e.name || '', action: e.action || '', details: e.details || '', reason: e.reason || '', by: e.moderatorTag || '', byId: e.moderatorId || '', at: e.at || 0 });
  }
  rows.sort((a, b) => b.at - a.at);
  return rows;
}

/** Numbers for the Overview section. */
async function stats(ctx, client, startedAt) {
  const now = Date.now();
  const history = allHistory(ctx);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  // Actions per day for the last 14 days (oldest first)
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const start = startOfToday.getTime() - i * DAY;
    days.push({ day: start, count: 0 });
  }
  for (const h of history) {
    const idx = Math.floor((h.at - days[0].day) / DAY);
    if (idx >= 0 && idx < days.length) days[idx].count += 1;
  }
  let strikes7 = 0;
  for (const list of Object.values(ctx.strikes.data)) for (const s of list) if (now - s.at < 7 * DAY) strikes7 += 1;
  let warnings7 = 0;
  for (const list of Object.values(ctx.warnings.data)) for (const w of list) if (now - w.at < 7 * DAY) warnings7 += 1;

  const [join, game, votes] = await Promise.all([
    cached(cache, 'join', 60_000, () => ctx.roblox.listJoinRequests(100)).catch(() => null),
    ctx.config.universeId ? Promise.resolve().then(() => ctx.roblox.getGame(ctx.config.universeId)).catch(() => null) : null,
    ctx.config.universeId ? cached(cache, 'votes', 300_000, () => ctx.roblox.getGameVotes([ctx.config.universeId])).catch(() => ({})) : {},
  ]);
  const v = votes && ctx.config.universeId ? votes[String(ctx.config.universeId)] : null;
  const ws = client && client.ws ? client.ws.ping : null;
  return {
    actionsToday: days[days.length - 1].count,
    actions7: days.slice(-7).reduce((n, d) => n + d.count, 0),
    days,
    strikes7,
    warnings7,
    joinRequests: join ? { count: join.requests.length, more: join.more } : null,
    linked: Object.keys(ctx.links.data).length,
    game: game ? { visits: game.visits, favorites: game.favoritedCount, playing: game.playing, maxPlayers: game.maxPlayers, updated: game.updated } : null,
    likes: v ? Math.round((v.up / Math.max(1, v.up + v.down)) * 100) : null,
    health: {
      discord: Boolean(client && client.isReady && client.isReady()),
      discordPing: typeof ws === 'number' && ws >= 0 ? ws : null,
      uptimeSeconds: Math.floor((now - startedAt) / 1000),
      gameCommands: Boolean(ctx.cloud && ctx.cloud.configured),
      // v49: how rank changes and join requests are done: 'key', 'cookie' (no key) or 'nokeyaccess'
      groupRoute: !ctx.roblox || !ctx.roblox.apiKey ? 'cookie' : ctx.roblox.groupKey && ctx.roblox.groupKey.ok === false ? 'nokeyaccess' : 'key',
      settingsPrivate: require('./features/secrets').status(require('./config').SETTINGS_PATH),
      // v50: other copies running from this folder, and iCloud syncing it
      otherCopies: require('./features/copies').describe(require('./features/copies').watch.state.others || []),
      icloud: require('./features/copies').watch.state.icloud || '',
      logChannel: Boolean(ctx.config.logChannelId),
      announcementChannel: Boolean(ctx.config.announcementChannelId),
    },
  };
}

/** The Group section: details and every rank with its member count. */
async function groupDetails(ctx) {
  const [info, roles] = await Promise.all([ctx.roblox.getGroupInfo(), ctx.roblox.getRoles({ fresh: true })]);
  const owner = info && info.owner ? info.owner : null;
  return {
    name: info.name,
    description: info.description || '',
    memberCount: info.memberCount,
    owner: owner ? { id: owner.userId, name: owner.username || owner.name } : null,
    shout: info.shout ? { body: info.shout.body || '', by: info.shout.poster ? nameOf(info.shout.poster) : '', at: info.shout.updated ? Date.parse(info.shout.updated) : null } : null,
    publicEntry: Boolean(info.publicEntryAllowed),
    locked: Boolean(info.isLocked),
    url: `https://www.roblox.com/communities/${ctx.config.groupId}`,
    roles: ladder(roles).map((r) => ({ id: r.id, name: r.name, rank: r.rank, members: r.memberCount ?? null, protected: (ctx.config.protectedRanks || []).includes(r.rank) })),
  };
}

/** The Game section: every game in ROBLOX_GAME_UNIVERSE_IDS. */
async function gamesDetails(ctx) {
  const ids = (ctx.config.gameUniverseIds && ctx.config.gameUniverseIds.length ? ctx.config.gameUniverseIds : [ctx.config.universeId]).filter(Boolean).map(String);
  const votes = await Promise.resolve().then(() => ctx.roblox.getGameVotes(ids)).catch(() => ({}));
  const games = await Promise.all(ids.map(async (id) => {
    const [g, thumb] = await Promise.all([
      Promise.resolve().then(() => ctx.roblox.getGame(id)).catch(() => null),
      Promise.resolve().then(() => ctx.roblox.getGameThumbnail(id)).catch(() => null),
    ]);
    const v = votes[id];
    return {
      universeId: id,
      main: id === String(ctx.config.universeId),
      name: g ? g.name : `Game ${id}`,
      playing: g ? g.playing : null,
      visits: g ? g.visits : null,
      favorites: g ? g.favoritedCount : null,
      maxPlayers: g ? g.maxPlayers : null,
      updated: g && g.updated ? Date.parse(g.updated) : null,
      likes: v ? { up: v.up, down: v.down, percent: Math.round((v.up / Math.max(1, v.up + v.down)) * 100) } : null,
      url: g && g.rootPlaceId ? `https://www.roblox.com/games/${g.rootPlaceId}` : null,
      thumbnail: thumb,
    };
  }));
  return { games, gameCommands: Boolean(ctx.cloud && ctx.cloud.configured) };
}

/** The Discord section: the server, its text channels and the bot's connection. */
async function discordDetails(ctx, client) {
  const guild = client && client.guilds ? client.guilds.cache.get(ctx.config.serverId) || (await client.guilds.fetch(ctx.config.serverId).catch(() => null)) : null;
  if (!guild) throw new UserError("The bot can't see your Discord server right now. Is it running and in the server?");
  const channels = [...guild.channels.cache.values()]
    .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map((c) => {
      const everyone = c.permissionOverwrites && c.permissionOverwrites.cache ? c.permissionOverwrites.cache.get(guild.id) : null;
      const locked = Boolean(everyone && everyone.deny && everyone.deny.has && everyone.deny.has('SendMessages'));
      return { id: c.id, name: c.name, slowmode: c.rateLimitPerUser || 0, locked, announcements: c.id === ctx.config.announcementChannelId, log: c.id === ctx.config.logChannelId };
    });
  return {
    name: guild.name,
    members: guild.memberCount ?? null,
    channels,
    roles: guild.roles && guild.roles.cache ? guild.roles.cache.size : null,
    ping: client.ws && client.ws.ping >= 0 ? client.ws.ping : null,
    botTag: client.user ? client.user.tag : '',
  };
}

/** Extra lists. Each returns { rows: [{ id, name, text, at, buttons }], more }. */
async function moreLists(ctx, client, type, params) {
  if (type === 'tempbans') {
    const rows = Object.entries(ctx.tempBans.data)
      .map(([id, t]) => ({ id, name: t.name || `ID ${id}`, text: `Lifts ${new Date(t.until).toLocaleString('en-GB')} (${timeLeft(t.until)} left)${t.reason && t.reason !== 'No reason given' ? ` · ${t.reason}` : ''}${t.moderatorTag ? ` · by ${t.moderatorTag}` : ''}`, at: null, until: t.until, buttons: ['groupunban'] }))
      .sort((a, b) => a.until - b.until);
    return { rows, more: false };
  }
  if (type === 'strikes') {
    const rows = Object.entries(ctx.strikes.data)
      .filter(([, list]) => list.length)
      .map(([id, list]) => {
        const last = list[list.length - 1];
        return { id, name: last.name || `ID ${id}`, count: list.length, text: `${list.length} strike${list.length === 1 ? '' : 's'} · latest: ${last.reason || 'no reason'}`, at: last.at, buttons: ['clearstrikes'] };
      })
      .sort((a, b) => b.count - a.count || b.at - a.at)
      .slice(0, 50);
    return { rows, more: false };
  }
  if (type === 'history') {
    const q = String(params.get('q') || '').trim().toLowerCase().slice(0, 60);
    const by = String(params.get('by') || '').trim().toLowerCase().slice(0, 60);
    let rows = allHistory(ctx);
    if (q) rows = rows.filter((h) => `${h.name} ${h.action} ${h.details} ${h.reason} ${h.userId}`.toLowerCase().includes(q));
    if (by) rows = rows.filter((h) => h.by.toLowerCase().includes(by));
    const total = rows.length;
    return {
      more: total > 100,
      total,
      rows: rows.slice(0, 100).map((h) => ({ id: h.userId, name: h.name || `ID ${h.userId}`, text: `${h.action}${h.details ? ` · ${h.details}` : ''}${h.reason && h.reason !== 'No reason given' ? ` · ${h.reason}` : ''} — by ${h.by || 'unknown'}`, at: h.at, buttons: [] })),
    };
  }
  if (type === 'warnings') {
    const rows = [];
    for (const [discordId, list] of Object.entries(ctx.warnings.data)) for (const w of list) rows.push({ discordId, ...w });
    rows.sort((a, b) => b.at - a.at);
    const shown = rows.slice(0, 50);
    const names = {};
    await Promise.all([...new Set(shown.map((r) => r.discordId))].map(async (id) => {
      const u = client && client.users ? await client.users.fetch(id).catch(() => null) : null;
      names[id] = u ? u.tag || u.username : `Discord ID ${id}`;
    }));
    return { more: rows.length > shown.length, rows: shown.map((w) => ({ id: null, name: names[w.discordId], text: `${w.reason || 'No reason'} — by ${w.moderatorTag || 'unknown'}`, at: w.at, buttons: [] })) };
  }
  if (type === 'links') {
    const entries = Object.entries(ctx.links.data);
    const names = {};
    await Promise.all(entries.slice(0, 100).map(async ([id]) => {
      const u = client && client.users ? await client.users.fetch(id).catch(() => null) : null;
      names[id] = u ? u.tag || u.username : `Discord ID ${id}`;
    }));
    return {
      more: entries.length > 100,
      rows: entries.slice(0, 100).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).map(([id, l]) => ({ id: l.robloxId, name: l.name || `ID ${l.robloxId}`, text: `Discord: ${names[id]}`, at: l.at || null, buttons: ['unlink'] })),
    };
  }
  if (type === 'points') {
    if (!ctx.cloud || !ctx.cloud.configured || !ctx.config.universeId) throw new UserError('Cafe points need ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID in settings.txt.');
    const board = await cached(cache, 'points', 300_000, async () => {
      const ids = await ctx.cloud.listDataStoreEntryIds(ctx.config.universeId, POINTS_STORE, { maxPages: 2 });
      const picked = ids.filter((id) => /^\d+$/.test(id)).slice(0, 60);
      const values = await Promise.all(picked.map(async (id) => {
        const v = await ctx.cloud.getDataStoreText(ctx.config.universeId, POINTS_STORE, id).catch(() => null);
        const n = Number(v);
        return { id, points: Number.isFinite(n) ? n : 0 };
      }));
      values.sort((a, b) => b.points - a.points);
      const top = values.slice(0, 25);
      const names = await ctx.roblox.getUsersByIds(top.map((x) => x.id)).catch(() => ({}));
      return { top: top.map((x) => ({ ...x, name: names[x.id] ? names[x.id].name : `ID ${x.id}` })), scanned: values.length, more: ids.length > picked.length };
    });
    return {
      more: board.more,
      rows: board.top.map((x, i) => ({ id: x.id, name: x.name, text: `#${i + 1} · ${x.points.toLocaleString('en-GB')} points`, at: null, buttons: [] })),
      note: `Top ${board.top.length} of ${board.scanned} players checked. Updates every 5 minutes.`,
    };
  }
  if (type === 'claims') {
    if (!ctx.cloud || !ctx.cloud.configured || !ctx.config.universeId) throw new UserError('Rank claims need ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID in settings.txt.');
    const ids = await ctx.cloud.listDataStoreEntryIds(ctx.config.universeId, CLAIMS_STORE, { maxPages: 1 }).catch((err) => {
      if (err.status === 404) return [];
      throw err;
    });
    const claims = (await Promise.all(ids.slice(0, 30).map(async (id) => {
      const raw = await ctx.cloud.getDataStoreText(ctx.config.universeId, CLAIMS_STORE, id).catch(() => null);
      try {
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch {
        return null;
      }
    }))).filter((c) => c && c.userId);
    const label = { pending: 'Waiting for the bot', done: 'Promoted', failed: 'Failed' };
    return {
      more: ids.length > 30,
      rows: claims
        .sort((a, b) => (b.at || 0) - (a.at || 0))
        .map((c) => ({ id: String(c.userId), name: c.name || `ID ${c.userId}`, text: `Rank ${c.rank} for ${c.cost} points · ${label[c.status] || c.status}${c.reason ? ` · ${c.reason}` : ''}`, at: c.at ? c.at * 1000 : null, buttons: [] })),
    };
  }
  return null;
}

function timeLeft(until) {
  const ms = Math.max(0, until - Date.now());
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days`;
  if (h >= 1) return `${h} hour${h === 1 ? '' : 's'}`;
  return `${Math.max(1, Math.round(ms / 60_000))} min`;
}

/** Every saved Roblox action as a CSV file (opens in Excel or Google Sheets). */
function historyCsv(ctx) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops spreadsheet formulas running
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [['Date', 'Roblox user ID', 'Roblox username', 'Action', 'Details', 'Reason', 'By'].join(',')];
  for (const h of allHistory(ctx)) {
    lines.push([new Date(h.at).toISOString(), h.userId, h.name, h.action, h.details, h.reason, h.by].map(cell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

module.exports = { stats, groupDetails, gamesDetails, discordDetails, moreLists, historyCsv, allHistory };
