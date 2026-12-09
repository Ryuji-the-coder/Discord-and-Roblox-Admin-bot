'use strict';

/**
 * Who is in each game server right now, by username.
 *
 * GameModeration (in each game) saves its server's player list every 30 seconds
 * in the "LiveServers_v1" data store, one entry per server, and removes it when
 * the server closes. This reads those lists with Open Cloud (the bot's API key
 * already has data store list and read access).
 *
 * Entry: { v, jobId, placeId, private, started, updated, max,
 *          players: [{ id, name, display, joined }] }   (times in seconds)
 */

const LIVE_STORE = 'LiveServers_v1'; // must match GameModeration
const STALE_SECONDS = 120; // a list not updated for 2 minutes is from a server that's gone
const CACHE_MS = 20_000;
const MAX_SERVERS_READ = 40; // per game, per check

let cache = { at: 0, value: null, pending: null };
const gone = new Set(); // "universe/jobId" lists already seen out of date (they never come back)

const isMissing = (err) => /not.?found|404/i.test(String(err && err.message));

function cleanPlayers(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && Number(p.id) > 0 && typeof p.name === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(p.name))
    .slice(0, 200)
    .map((p) => ({
      id: Number(p.id),
      name: p.name,
      displayName: typeof p.display === 'string' ? p.display.slice(0, 40) : p.name,
      joined: Number(p.joined) > 0 ? Number(p.joined) * 1000 : null,
    }));
}

async function readGame(ctx, universeId, now) {
  const game = await Promise.resolve().then(() => ctx.roblox.getGame(universeId)).catch(() => null);
  const out = { universeId, name: game ? game.name : `Game ${universeId}`, url: game && game.rootPlaceId ? `https://www.roblox.com/games/${game.rootPlaceId}` : null, reporting: false, servers: [], error: null };
  let ids;
  try {
    ids = await ctx.cloud.listDataStoreEntryIds(universeId, LIVE_STORE, { maxPages: 2 });
  } catch (err) {
    if (!isMissing(err)) out.error = err.message;
    return out;
  }
  const fresh = ids.filter((id) => !gone.has(`${universeId}/${id}`)).slice(0, MAX_SERVERS_READ);
  out.reporting = ids.length > 0;
  const lists = await Promise.all(fresh.map((id) => ctx.cloud.getDataStoreText(universeId, LIVE_STORE, id).then((v) => [id, v], () => [id, null])));
  for (const [id, raw] of lists) {
    let value = raw;
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        value = null;
      }
    }
    if (!value || typeof value !== 'object' || !(Number(value.updated) > 0)) continue;
    if (now / 1000 - Number(value.updated) > STALE_SECONDS) {
      gone.add(`${universeId}/${id}`);
      continue;
    }
    out.servers.push({
      jobId: String(value.jobId || id),
      placeId: Number(value.placeId) || null,
      private: Boolean(value.private),
      started: Number(value.started) > 0 ? Number(value.started) * 1000 : null,
      updated: Number(value.updated) * 1000,
      max: Number(value.max) || null,
      players: cleanPlayers(value.players),
      // which of our game scripts this server runs, e.g. { GameModeration: 3, PointsAndRanks: 4 }
      scripts: value.scripts && typeof value.scripts === 'object' ? Object.fromEntries(Object.entries(value.scripts).filter(([k, v]) => /^[A-Za-z]{2,30}$/.test(k) && Number.isFinite(Number(v))).slice(0, 20).map(([k, v]) => [k, Number(v)])) : null,
    });
  }
  // Busiest first, then the oldest
  out.servers.sort((a, b) => b.players.length - a.players.length || (a.started || 0) - (b.started || 0));
  return out;
}

/** Every game's servers and who is in them. Cached for 20 seconds. */
async function liveServers(ctx, { fresh = false } = {}) {
  if (!ctx.cloud || !ctx.cloud.configured) return { gameOn: false, games: [], at: Date.now() };
  if (!fresh && cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (cache.pending) return cache.pending;
  cache.pending = (async () => {
    const now = Date.now();
    const universes = [...new Set([ctx.config.universeId, ...(ctx.config.gameUniverseIds || [])].filter(Boolean).map(String))];
    const games = await Promise.all(universes.map((u) => readGame(ctx, u, now)));
    const value = { gameOn: true, games, at: now };
    cache = { at: Date.now(), value, pending: null };
    return value;
  })().finally(() => {
    cache.pending = null;
  });
  return cache.pending;
}

/** Where a Roblox user is playing right now, or null. */
async function findInGame(ctx, userId) {
  const live = await liveServers(ctx);
  for (const g of live.games) {
    for (const s of g.servers) {
      const p = s.players.find((x) => x.id === Number(userId));
      if (p) return { universeId: g.universeId, game: g.name, jobId: s.jobId, private: s.private, joined: p.joined, players: s.players.length };
    }
  }
  return null;
}

/** "1h 5m" / "12 minutes" */
function since(ms, now = Date.now()) {
  const mins = Math.max(0, Math.floor((now - ms) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h) return `${h}h${m ? ` ${m}m` : ''}`;
  if (!mins) return 'under a minute';
  return `${mins} minute${mins === 1 ? '' : 's'}`;
}

function resetLiveCache() {
  cache = { at: 0, value: null, pending: null };
  gone.clear();
}

module.exports = { LIVE_STORE, STALE_SECONDS, liveServers, findInGame, since, resetLiveCache };
