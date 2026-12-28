'use strict';

/**
 * Quiz Centre add-on for the bot.
 *
 *  - Blacklist: saved in data/quiz-blacklist.json and copied into every group game's
 *    data store (QuizBlacklist / list). The Quiz Centre game reads it and kicks anyone listed.
 *  - Pending promotions: when the game can't promote someone who passed, it adds them to
 *    the QuizCentrePending / list data store entry. /quizpending reads it.
 *
 * The data store names must match QuizServer in Roblox Studio. Do not change them.
 */

const fs = require('node:fs');
const path = require('node:path');

const BLACKLIST_STORE = 'QuizBlacklist';
const PENDING_STORE = 'QuizCentrePending';
const ENTRY = 'list';
const DEFAULT_FILE = path.join(__dirname, '..', 'data', 'quiz-blacklist.json');

class QuizBlacklistStore {
  constructor(file = DEFAULT_FILE) {
    this.file = file;
    this.data = {}; // { robloxUserId: { name, reason, by, at } }
    this.data = require('./jsonFile').readRecord(file, 'an empty quiz blacklist');
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = require('./jsonFile').tempFor(this.file);
    fs.writeFileSync(temp, JSON.stringify(this.data, null, 2));
    fs.renameSync(temp, this.file);
  }

  has(userId) {
    return Boolean(this.data[String(userId)]);
  }

  get(userId) {
    return this.data[String(userId)] || null;
  }

  add(userId, { name, reason, by }) {
    this.data[String(userId)] = { name, reason: reason || '', by, at: Date.now() };
    this.save();
  }

  remove(userId) {
    const had = this.has(userId);
    delete this.data[String(userId)];
    if (had) this.save();
    return had;
  }

  list() {
    return Object.entries(this.data)
      .map(([userId, entry]) => ({ userId, ...entry }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
}

let shared = null;
/** The bot's one blacklist (tests can put their own on ctx.quizBlacklist). */
function blacklistStore(ctx) {
  if (ctx && ctx.quizBlacklist) return ctx.quizBlacklist;
  if (!shared) shared = new QuizBlacklistStore();
  return shared;
}

/**
 * Copies the blacklist into every game, then tells running servers to reload it
 * (anyone blacklisted who is playing the quiz right now gets kicked).
 * The staff-only reason stays in the bot; games only get names and IDs.
 */
async function syncBlacklist(ctx) {
  const users = {};
  for (const entry of blacklistStore(ctx).list()) {
    users[String(entry.userId)] = { name: entry.name, by: entry.by, at: entry.at };
  }
  const text = JSON.stringify({ v: 1, updated: new Date().toISOString(), users });

  const results = [];
  for (const universeId of ctx.config.gameUniverseIds || []) {
    try {
      await ctx.cloud.setDataStoreText(universeId, BLACKLIST_STORE, ENTRY, text);
      await ctx.cloud.publish({ action: 'quizblacklist' }, universeId).catch(() => {});
      results.push({ universeId, ok: true });
    } catch (err) {
      results.push({ universeId, ok: false, error: err.message });
    }
  }
  return results;
}

/** One line per game for a Discord reply. */
function describeResults(results) {
  if (!results.length) return 'No games are set up. Add ROBLOX_UNIVERSE_ID (and ROBLOX_GAME_UNIVERSE_IDS) to settings.txt.';
  return results
    .map((r) => (r.ok ? `✅ Game ${r.universeId}: updated` : `❌ Game ${r.universeId}: ${r.error}`))
    .join('\n')
    .slice(0, 1000);
}

/** The game saves a table; the bot saves text. Accept both, and [] for an empty list. */
function decodeList(value) {
  let data = value;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const users = data.users;
  if (!users || typeof users !== 'object' || Array.isArray(users)) return {};
  return users;
}

function isMissingEntry(err) {
  return /not.?found|404/i.test(String(err && err.message));
}

/** Everyone who passed but wasn't promoted, from every game. */
async function readPending(ctx) {
  const people = [];
  const problems = [];
  for (const universeId of ctx.config.gameUniverseIds || []) {
    let value = null;
    try {
      value = await ctx.cloud.getDataStoreText(universeId, PENDING_STORE, ENTRY);
    } catch (err) {
      if (!isMissingEntry(err)) problems.push({ universeId, error: err.message });
      continue;
    }
    for (const [userId, entry] of Object.entries(decodeList(value))) {
      people.push({ universeId, userId, ...(entry || {}) });
    }
  }
  people.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  return { people, problems };
}

/** Writes the pending list back without the given user IDs (for /quizpending clear:True). */
async function removePending(ctx, universeId, userIds) {
  // v52.2: "couldn't read the list" used to count as "the list is empty", which wiped everyone waiting
  const value = await ctx.cloud.getDataStoreText(universeId, PENDING_STORE, ENTRY).catch((err) => {
    if (isMissingEntry(err)) return null;
    throw err;
  });
  const users = decodeList(value);
  for (const id of userIds) delete users[String(id)];
  await ctx.cloud.setDataStoreText(universeId, PENDING_STORE, ENTRY, JSON.stringify({ v: 1, users }));
}

/** A user's current rank in the group (public Roblox API, no login needed). Null if unknown. */
async function currentRank(groupId, userId) {
  try {
    const res = await fetch(`https://groups.roblox.com/v2/users/${encodeURIComponent(userId)}/groups/roles`);
    if (!res.ok) return null;
    const body = await res.json();
    const match = (body.data || []).find((g) => g.group && String(g.group.id) === String(groupId));
    return match ? Number(match.role.rank) : 0;
  } catch {
    return null;
  }
}

module.exports = {
  QuizBlacklistStore,
  blacklistStore,
  syncBlacklist,
  describeResults,
  readPending,
  removePending,
  currentRank,
  decodeList,
  BLACKLIST_STORE,
  PENDING_STORE,
  ENTRY,
};
