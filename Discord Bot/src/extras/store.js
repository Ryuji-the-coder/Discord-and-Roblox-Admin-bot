'use strict';

/** Saved data for the v31 add-ons (data/extras.json). */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const SECTIONS = {
  giveaways: [], // { id, guildId, channelId, messageId, prize, endsAt, winners, entrants: [], ended, winnerIds: [], by, rules }
  inviteUses: {}, // guildId -> { code: { uses, inviterId } }
  inviteCounts: {}, // guildId -> { inviterId: { joins, left, fake } }
  joinedBy: {}, // guildId -> { memberId: { inviterId, fake } }
  birthdays: {}, // discordId -> { d, m }
  birthdayRoles: {}, // guildId -> { date, given: [discordId] }
  reviews: [], // { id, n, guildId, userId, name, stars, text, at, channelId, messageId, removed }
  milestones: {}, // key -> last step reached
  gameUpdated: {}, // universeId -> updated (ISO text)
  raid: {}, // guildId -> { lockedUntil, prevLevel, by }
  rankwatch: { lastAt: 0, seen: [] },
  staffneeded: { lastAt: 0 },
  sales: { days: {}, seen: [], lastPostedDate: '' }, // days: 'YYYY-MM-DD' -> { robux, count, items: { name: { count, robux } } }
  boosters: {}, // guildId -> [discordId]
  done: {}, // one-off keys (e.g. birthday posted)
};

class ExtrasStore {
  constructor(file = path.join(DATA_DIR, 'extras.json')) {
    this.file = file;
    const saved = readJson(file, {}) || {};
    for (const [k, empty] of Object.entries(SECTIONS)) {
      const v = saved[k];
      this[k] = Array.isArray(empty) ? (Array.isArray(v) ? v : []) : v && typeof v === 'object' && !Array.isArray(v) ? v : JSON.parse(JSON.stringify(empty));
    }
  }

  save() {
    this.giveaways = this.giveaways.slice(-200);
    this.reviews = this.reviews.slice(-2000);
    this.rankwatch.seen = (this.rankwatch.seen || []).slice(-500);
    this.sales.seen = (this.sales.seen || []).slice(-3000);
    const days = Object.keys(this.sales.days).sort();
    for (const d of days.slice(0, Math.max(0, days.length - 400))) delete this.sales.days[d];
    const keys = Object.keys(this.done);
    if (keys.length > 3000) for (const k of keys.slice(0, keys.length - 3000)) delete this.done[k];
    writeJson(this.file, Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, this[k]])));
  }

  once(key) {
    if (this.done[key]) return false;
    this.done[key] = Date.now();
    this.save();
    return true;
  }
}

const newId = () => crypto.randomBytes(4).toString('hex');

/** The shared store (kept on the main ctx). */
function xs(ctx) {
  const root = (ctx && ctx.rootCtx) || ctx;
  if (!root.extras) root.extras = new ExtrasStore();
  return root.extras;
}

module.exports = { ExtrasStore, xs, newId };
