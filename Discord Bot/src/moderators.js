'use strict';

/**
 * In-game moderators. The list is saved in data/moderators.json and copied into
 * every group game's data store, where the AdminPanel script reads it.
 */

const fs = require('node:fs');
const path = require('node:path');

/** Must match the AdminPanel script in the game. */
const DATA_STORE = 'DiscordModerators';
const ENTRY = 'list';

class ModeratorStore {
  constructor(file) {
    this.file = file;
    this.data = {}; // { robloxUserId: { name, addedBy, at } }
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`[data] Couldn't read ${file} (${err.message}). Starting with no moderators.`);
    }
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

  add(userId, { name, addedBy }) {
    this.data[String(userId)] = { name, addedBy, at: Date.now() };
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
      .map(([userId, m]) => ({ userId, ...m }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
}

/**
 * Copies the moderator list into every game, then tells running servers to reload it.
 * Returns [{ universeId, ok, error }] so callers can say which games were updated.
 */
async function syncModerators(ctx) {
  const ids = ctx.config.gameUniverseIds || [];
  const text = JSON.stringify({
    v: 1,
    updated: new Date().toISOString(),
    moderators: ctx.moderators.list().map((m) => ({ userId: Number(m.userId), name: m.name })),
  });
  const results = [];
  for (const universeId of ids) {
    try {
      await ctx.cloud.setDataStoreText(universeId, DATA_STORE, ENTRY, text);
      // Running servers reload straight away; new servers read the data store when they start.
      await ctx.cloud.publish({ action: 'modlist' }, universeId).catch(() => {});
      results.push({ universeId, ok: true });
    } catch (err) {
      results.push({ universeId, ok: false, error: err.message });
    }
  }
  return results;
}

/** One line per game for a Discord reply. */
function describeSync(results) {
  if (!results.length) return 'No games are set up. Add ROBLOX_UNIVERSE_ID (and ROBLOX_GAME_UNIVERSE_IDS) to settings.txt.';
  return results.map((r) => (r.ok ? `✅ Game ${r.universeId}: updated` : `❌ Game ${r.universeId}: ${r.error}`)).join('\n').slice(0, 1000);
}

module.exports = { ModeratorStore, syncModerators, describeSync, DATA_STORE, ENTRY };
