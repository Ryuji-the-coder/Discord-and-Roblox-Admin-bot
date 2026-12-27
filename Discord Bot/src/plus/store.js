'use strict';

/** Saved data for the v35 features (data/plus.json). */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const SECTIONS = {
  cases: { seq: 0, items: [] }, // { n, at, action, target, by, reason, details }
  approvals: [], // two-person approval { id, at, by, body, summary, perm, status, decidedBy, decidedAt, result }
  bugs: [], // { id, at, discordId, discordName, robloxName, what, where, steps, file, status, ... }
  partners: [], // { id, name, link, ad, contact, renew, everyDays, lastPosted, reminded }
  specials: { items: [], title: '', updated: 0, by: '' },
  restarts: [], // { id, at, universeId, preset, customText, seconds, repeat, warned: [], by, done }
  locks: [], // v50: booked staff-only mode changes { id, at, on, message, repeat, by, done }
  lock: { on: false },
  advent: {}, // year -> { discordId: [days] }
  modmail: {}, // discordId -> { channelId, guildId, opened, last }
  gate: {}, // `${guildId}:${userId}` -> { joined, answer, tries }
  linkHistory: {}, // discordId -> [{ robloxId, name, at }]
  starts: [], // bot start times (crash-loop check)
  swaps: [], // shift swaps waiting for a manager
  seen: {}, // discordId -> last Discord message time (inactive staff check)
  done: {},
};

class PlusStore {
  constructor(file = path.join(DATA_DIR, 'plus.json')) {
    this.file = file;
    const saved = readJson(file, {}) || {};
    for (const [k, empty] of Object.entries(SECTIONS)) {
      const v = saved[k];
      this[k] = Array.isArray(empty) ? (Array.isArray(v) ? v : []) : v && typeof v === 'object' && !Array.isArray(v) ? v : JSON.parse(JSON.stringify(empty));
    }
    if (!Array.isArray(this.cases.items)) this.cases = { seq: 0, items: [] };
  }

  save() {
    this.cases.items = this.cases.items.slice(-20000);
    this.approvals = this.approvals.slice(-500);
    this.bugs = this.bugs.slice(-2000);
    this.restarts = this.restarts.filter((r) => !r.done || r.at > Date.now() - 30 * 86_400_000).slice(-200);
    this.starts = this.starts.slice(-20);
    this.swaps = this.swaps.slice(-300);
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

function ps(ctx) {
  const root = (ctx && ctx.rootCtx) || ctx;
  if (!root.plus) root.plus = new PlusStore();
  return root.plus;
}

module.exports = { PlusStore, ps, newId };
