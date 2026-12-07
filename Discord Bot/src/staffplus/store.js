'use strict';

/**
 * One saved file for the "staff plus" features (data/staffplus.json): kudos, suggestions,
 * mentors, availability, languages, handover notes, polls, events, notices, rules,
 * knowledge-check questions, saved replies, ratings, exit feedback, calendar links...
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const SECTIONS = {
  kudos: [], // { id, from, fromName, to, toName, toRoblox, reason, at }
  suggestions: [], // { id, text, by, byName, anonymous, at, votes: [discordId], status, reply, messageId, channelId }
  mentors: {}, // menteeRobloxId -> { mentorId, mentorName, menteeName, at, checks: { key: at } }
  people: {}, // robloxId -> { name, languages, timezone, availability: { days, from, to, note }, oncall, firstSeen, calToken }
  handovers: [], // { type, from, note, at, readBy }
  noShows: [], // { robloxId, name, slotAt, type, role, at }
  ghosts: [], // { sessionId, type, host, at, why }
  polls: [], // { id, question, options, votes: { discordId: index }, anonymous, closesAt, closed, channelId, messageId, by, staffOnly, kind }
  events: [], // { id, title, at, details, rsvp: { discordId: 'going'|'maybe'|'no' }, names: { discordId: name }, channelId, messageId, by, reminded }
  notices: [], // { id, title, text, at, by, readers: { discordId: at }, channelId, messageId }
  rules: [], // [text]
  questions: [], // { id, q, answers: [], correct, why }
  answers: {}, // discordId -> { right, wrong, last }
  askedLog: [], // { qid, at, channelId, messageId, answered: { discordId: index } }
  replies: [], // saved ticket replies { id, name, text }
  ratings: [], // { ticketId, discordId, stars, at }
  exits: [], // { robloxId, name, text, at }
  roster: {}, // robloxId -> { name, rank, seen } (staff list as last seen, for leavers and anniversaries)
  posted: {}, // keys of one-off posts already made (anniversaries, burnout notes, staff of the month...)
};

class StaffPlusStore {
  constructor(file = path.join(DATA_DIR, 'staffplus.json')) {
    this.file = file;
    const saved = readJson(file, {});
    for (const [k, empty] of Object.entries(SECTIONS)) {
      const v = saved && saved[k];
      this[k] = Array.isArray(empty) ? (Array.isArray(v) ? v : []) : v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    }
  }

  save() {
    // keep the lists from growing forever
    this.kudos = this.kudos.slice(-2000);
    this.suggestions = this.suggestions.slice(-500);
    this.handovers = this.handovers.slice(-50);
    this.noShows = this.noShows.slice(-500);
    this.ghosts = this.ghosts.slice(-200);
    this.polls = this.polls.slice(-100);
    this.events = this.events.slice(-100);
    this.notices = this.notices.slice(-100);
    this.askedLog = this.askedLog.slice(-100);
    this.ratings = this.ratings.slice(-1000);
    this.exits = this.exits.slice(-300);
    writeJson(this.file, Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, this[k]])));
  }

  person(robloxId, name) {
    const k = String(robloxId);
    if (!this.people[k]) this.people[k] = {};
    if (name) this.people[k].name = name;
    return this.people[k];
  }

  calToken(robloxId) {
    const p = this.person(robloxId);
    if (!p.calToken) {
      p.calToken = crypto.randomBytes(18).toString('hex');
      this.save();
    }
    return p.calToken;
  }

  byCalToken(token) {
    const hit = Object.entries(this.people).find(([, p]) => p.calToken && p.calToken === String(token));
    return hit ? { robloxId: Number(hit[0]), ...hit[1] } : null;
  }

  once(key) {
    if (this.posted[key]) return false;
    this.posted[key] = Date.now();
    const keys = Object.keys(this.posted);
    if (keys.length > 3000) for (const old of keys.slice(0, keys.length - 3000)) delete this.posted[old];
    this.save();
    return true;
  }
}

const newId = () => crypto.randomBytes(5).toString('hex');

module.exports = { StaffPlusStore, newId };
