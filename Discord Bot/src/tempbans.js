'use strict';

/**
 * Temporary Roblox group bans. Each one is saved to data/tempbans.json with
 * the time it should end; the bot checks once a minute and lifts the ban.
 */

const fs = require('node:fs');
const path = require('node:path');
const { COLORS, buildLogEmbed, postLog, robloxName } = require('./util');

class TempBanStore {
  constructor(file) {
    this.file = file;
    this.data = require('./jsonFile').readRecord(file, 'no temporary bans');
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = require('./jsonFile').tempFor(this.file);
    fs.writeFileSync(temp, JSON.stringify(this.data, null, 2));
    fs.renameSync(temp, this.file);
  }

  /** entry: { until, name, displayName, moderatorId, moderatorTag, reason } */
  set(userId, entry) {
    this.data[String(userId)] = entry;
    this.save();
  }

  get(userId) {
    return this.data[String(userId)] || null;
  }

  remove(userId) {
    if (!this.data[String(userId)]) return false;
    delete this.data[String(userId)];
    this.save();
    return true;
  }

  /** Temporary bans whose time is up. */
  due(now = Date.now()) {
    return Object.entries(this.data)
      .filter(([, entry]) => entry.until <= now)
      .map(([userId, entry]) => ({ userId, ...entry }));
  }
}

/**
 * Lifts every temporary ban whose time is up. Called once a minute.
 * Returns the user IDs that were unbanned.
 */
async function liftExpiredTempBans(ctx, client, now = Date.now()) {
  const lifted = [];
  for (const entry of ctx.tempBans.due(now)) {
    const user = { id: entry.userId, name: entry.name, displayName: entry.displayName || entry.name };
    const target = `${robloxName(user)}\nID ${entry.userId}`;

    try {
      await ctx.roblox.unban(entry.userId);
    } catch (err) {
      if (err.status === 400 || err.status === 404) {
        // Roblox says there is no ban to lift, e.g. someone already unbanned them on the website.
        ctx.tempBans.remove(entry.userId);
        await postLog(client, ctx.config, buildLogEmbed({
          action: 'Roblox group: temporary ban timer ended',
          target,
          by: 'Automatic (timer)',
          details: `Roblox reported no ban to lift, so nothing was changed. ${err.apiMessage ? `Roblox said: "${err.apiMessage}"` : ''}`.trim(),
          color: COLORS.neutral,
        }));
        continue;
      }
      // Keep the ban on the list and try again next minute.
      console.warn(`[tempban] Couldn't lift the temporary ban on ${entry.name} (${entry.userId}) yet: ${err.message}`);
      // The Roblox login or the connection: the others would fail too. Anything else is only about this person,
      // so carry on with the rest (v52: before, one stuck ban held up everyone after it).
      if (!err.status || err.status === 401 || err.status === 429 || err.status >= 500) break;
      continue;
    }

    ctx.tempBans.remove(entry.userId);
    ctx.history.add(entry.userId, { action: 'Temporary group ban ended', details: 'Lifted automatically', moderatorTag: 'Automatic' });
    await postLog(client, ctx.config, buildLogEmbed({
      action: 'Roblox group: temporary ban ended',
      target,
      by: 'Automatic (timer)',
      details: `They can join the group again. Originally banned by ${entry.moderatorTag || 'unknown'}.`,
      reason: entry.reason,
      color: COLORS.ok,
    }));
    lifted.push(entry.userId);
  }
  return lifted;
}

module.exports = { TempBanStore, liftExpiredTempBans };
