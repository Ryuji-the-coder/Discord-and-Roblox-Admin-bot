'use strict';

/** Saved data for the v32 features (data/more.json). */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const SECTIONS = {
  panic: { on: false }, // { on, at, by, reason }
  tempRanks: [], // { id, robloxId, name, rank, roleId, prevRoleId, prevRank, until, by, reason, done }
  tempRoles: [], // { id, guildId, userId, roleId, until, by, done }
  panels: [], // { id, guildId, channelId, messageId, title, roles: [roleId] }
  stickies: {}, // channelId -> { text, messageId, by }
  reminders: [], // { id, userId, text, at, channelId, done }
  starboard: {}, // messageId -> boardMessageId
  levels: {}, // guildId -> { userId: { xp, level, last } }
  qotd: { asked: [] },
  hours: [], // { id, guildId, channelId, open, close, days: [0-6], state }
  wall: { seen: [] },
  points: { active: null, announced: [] }, // double points
  boards: {}, // guildId -> { messageId, channelId }
  weekly: { snapshots: [] }, // { at, groupMembers, discordMembers }
  nudged: {}, // ticketId -> time
  heartbeat: { token: '' },
  appeals: [], // ban appeals { id, type, discordId, robloxId, reason, why, status, decidedBy, ... }
  done: {},
};

class MoreStore {
  constructor(file = path.join(DATA_DIR, 'more.json')) {
    this.file = file;
    const saved = readJson(file, {}) || {};
    for (const [k, empty] of Object.entries(SECTIONS)) {
      const v = saved[k];
      this[k] = Array.isArray(empty) ? (Array.isArray(v) ? v : []) : v && typeof v === 'object' && !Array.isArray(v) ? v : JSON.parse(JSON.stringify(empty));
    }
  }

  save() {
    const old = Date.now() - 30 * 86_400_000;
    this.tempRanks = this.tempRanks.filter((t) => !t.done || t.until > old).slice(-500);
    this.tempRoles = this.tempRoles.filter((t) => !t.done || t.until > old).slice(-500);
    this.reminders = this.reminders.filter((r) => !r.done || r.at > old).slice(-2000);
    this.wall.seen = (this.wall.seen || []).slice(-500);
    this.qotd.asked = (this.qotd.asked || []).slice(-1000);
    this.weekly.snapshots = (this.weekly.snapshots || []).slice(-20);
    const sb = Object.keys(this.starboard);
    if (sb.length > 3000) for (const k of sb.slice(0, sb.length - 3000)) delete this.starboard[k];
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

  token() {
    if (!this.heartbeat.token) {
      this.heartbeat.token = crypto.randomBytes(16).toString('hex');
      this.save();
    }
    return this.heartbeat.token;
  }
}

const newId = () => crypto.randomBytes(4).toString('hex');

function ms(ctx) {
  const root = (ctx && ctx.rootCtx) || ctx;
  if (!root.more) root.more = new MoreStore();
  return root.more;
}

module.exports = { MoreStore, ms, newId };
