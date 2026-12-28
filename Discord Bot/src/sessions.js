'use strict';

/**
 * Shifts and training sessions, beyond announcing one right now (hosting.js):
 *  - SessionLog: every session announced (Discord /host, the dashboard or the
 *    schedule) and when it ended, in data/session-log.json (newest 300).
 *  - ScheduleStore: sessions booked ahead, in data/scheduled-sessions.json.
 *    runDueSessions() is called every 30 seconds and announces them on time.
 *  - endSession(): "The shift is over, thanks for coming!" in the game and Discord.
 */

const crypto = require('node:crypto');
const path = require('node:path');

const { EmbedBuilder, PermissionFlagsBits, escapeMarkdown } = require('discord.js');
const { UserError } = require('./errors');
const { DATA_DIR } = require('./listStore');
const { readJson, writeJson } = require('./jsonFile');
const { SESSION_TYPES, STARTS_IN, hostSession } = require('./hosting');
const { buildLogEmbed, postLog, COLORS } = require('./util');

const MAX_LOG = 300;
const MAX_SCHEDULED = 150;
const LATE_LIMIT_MS = 20 * 60_000; // a booked session more than 20 minutes late (bot was off) is skipped
const RETRY_MS = 10 * 60_000; // v52.1: keep trying this long if nothing could be sent (Discord and Roblox both down)
const OPEN_FOR_MS = 8 * 3_600_000; // "end session" matches a session announced in the last 8 hours
const END_COOLDOWN_MS = 2 * 60_000;

const END_TEXT = {
  shift: { gameTitle: 'Shift concluded', discordTitle: '☕ Shift concluded', game: 'The shift has concluded. Thank you to everyone who came to work!', discord: 'Thank you to everyone who came to work!' },
  training: { gameTitle: 'Training concluded', discordTitle: '🎓 Training session concluded', game: 'The training session has concluded. Thanks for taking part, and well done!', discord: 'Thanks to everyone who took part, and well done!' },
};

const lastEnded = new Map(); // type -> time

function lasted(ms) {
  const mins = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m} minute${m === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------- log

class SessionLog {
  constructor(file = path.join(DATA_DIR, 'session-log.json')) {
    this.file = file;
    const saved = readJson(file, []);
    this.items = Array.isArray(saved) ? saved : [];
  }

  save() {
    writeJson(this.file, this.items);
  }

  add({ type, host, by = '', note = '', startsAt = null, source = '', team = null }) {
    const member = (p) => (p ? { id: p.id ? Number(p.id) : null, name: String(p.name).slice(0, 40) } : null);
    const entry = {
      id: crypto.randomBytes(6).toString('hex'),
      type,
      host: host && host.id ? { id: Number(host.id), name: String(host.name) } : { id: null, name: String((host && host.name) || host || '') },
      by: String(by).slice(0, 80),
      note: String(note || '').slice(0, 150),
      at: Date.now(),
      startsAt: startsAt || null,
      endedAt: null,
      source: String(source).slice(0, 20),
      cohost: team && team.cohost ? member(team.cohost) : null,
      helpers: team && Array.isArray(team.helpers) ? team.helpers.map(member).filter(Boolean).slice(0, 10) : [],
    };
    this.items.push(entry);
    if (this.items.length > MAX_LOG) this.items.splice(0, this.items.length - MAX_LOG);
    this.save();
    return entry;
  }

  /** The latest session of this type announced in the last 8 hours that hasn't ended. */
  openSession(type, now = Date.now()) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const s = this.items[i];
      if (s.type === type && !s.endedAt && now - s.at < OPEN_FOR_MS) return s;
    }
    return null;
  }

  /** Every session announced in the last 8 hours that hasn't been concluded, newest first. */
  running(now = Date.now()) {
    return this.items.filter((s) => !s.endedAt && now - s.at < OPEN_FOR_MS).reverse();
  }

  end(id, at = Date.now()) {
    const s = this.items.find((x) => x.id === id);
    if (s) {
      s.endedAt = at;
      this.save();
    }
    return s;
  }

  recent(n = 25) {
    return this.items.slice(-n).reverse();
  }

  /** Who hosted the most in the last `days` days. */
  topHosts(days = 30, now = Date.now()) {
    const since = now - days * 86_400_000;
    const by = new Map();
    for (const s of this.items) {
      if (s.at < since || !s.host || !s.host.name) continue;
      const key = s.host.id ? `id:${s.host.id}` : `name:${s.host.name.toLowerCase()}`;
      const row = by.get(key) || { id: s.host.id, name: s.host.name, shift: 0, training: 0, total: 0 };
      row.total += 1;
      if (s.type === 'training') row.training += 1;
      else row.shift += 1;
      row.name = s.host.name;
      by.set(key, row);
    }
    return [...by.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 10);
  }
}

// ---------------------------------------------------------------- schedule

const REPEATS = { daily: { label: 'Every day', days: 1, ahead: 7 }, weekly: { label: 'Every week', days: 7, ahead: 14 } };
const MAX_RULES = 30;
const REMINDER_MINUTES = 20; // claimed staff get a reminder this long before the start time

/** The same time of day, `days` later (follows the clock change in spring and autumn). */
function addDays(ms, days) {
  const d = new Date(ms);
  d.setDate(d.getDate() + days);
  return d.getTime();
}
const nextWeek = (ms) => addDays(ms, 7);

const ROLES = {
  host: 'Host',
  cohost: 'Co-host',
  helper: 'Helper',
};
const MAX_HELPERS = 10;
const shortWhen = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const timeOfDay = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** A person in a slot: a Roblox account, plus their Discord account (for reminders) and how they claimed it. */
function person(p) {
  if (!p) return null;
  const extra = {
    ...(p.displayName ? { displayName: String(p.displayName).slice(0, 40) } : {}),
    ...(p.via ? { via: String(p.via).slice(0, 60) } : {}),
    ...(p.discordId && /^\d{15,25}$/.test(String(p.discordId)) ? { discordId: String(p.discordId) } : {}),
  };
  if (p.id) return { id: Number(p.id), name: String(p.name).slice(0, 40), ...extra };
  const name = String(p.name || p || '').trim().slice(0, 40);
  return name ? { id: null, name, ...extra } : null;
}
const samePerson = (a, b) => Boolean(a && b && (a.id && b.id ? Number(a.id) === Number(b.id) : String(a.name).toLowerCase() === String(b.name).toLowerCase()));
const personKey = (p) => (p.id ? `id:${p.id}` : `name:${String(p.name).toLowerCase()}`);

/** Everyone who has claimed a spot on a slot, with their spot. */
function claimers(slot) {
  const out = [];
  if (slot.host) out.push({ ...slot.host, role: 'host' });
  if (slot.cohost) out.push({ ...slot.cohost, role: 'cohost' });
  for (const h of slot.helpers || []) out.push({ ...h, role: 'helper' });
  return out;
}

/**
 * Shift and training slots booked ahead.
 *  - items: single slots, each with its own Host, Co-host and Helper spots that staff claim.
 *  - rules: "every day at 19:00" or "every week on Friday at 19:00". Each rule keeps
 *    slots made for the next 7 days (daily) or 14 days (weekly), so staff can claim
 *    any of them ahead of time.
 * A slot stays on the list until its start time, then goes; rules make the next ones.
 */
class ScheduleStore {
  constructor(file = path.join(DATA_DIR, 'scheduled-sessions.json')) {
    this.file = file;
    const saved = readJson(file, []);
    const rawItems = Array.isArray(saved) ? saved : Array.isArray(saved && saved.items) ? saved.items : [];
    this.rules = Array.isArray(saved && saved.rules) ? saved.rules.filter((r) => r && r.id && SESSION_TYPES[r.type] && REPEATS[r.every]) : [];
    this.items = [];
    for (const s of rawItems) {
      if (!s || !s.id || !SESSION_TYPES[s.type] || !Number(s.at)) continue;
      const item = {
        cohost: null,
        helpers: [],
        helperSpots: 0,
        reminded: [],
        announced: false,
        ruleId: null,
        ...s,
        fixedHost: s.fixedHost !== undefined ? Boolean(s.fixedHost) : Boolean(s.host && s.host.name),
        host: s.host && s.host.name ? s.host : null,
      };
      // Older versions kept "repeat every week" on the slot itself: turn that into a rule.
      if (s.repeat === true && !s.ruleId) {
        const rule = { id: crypto.randomBytes(6).toString('hex'), type: s.type, every: 'weekly', first: s.at, until: s.at, notice: s.notice, host: item.fixedHost ? item.host : null, helperSpots: item.helperSpots, note: s.note || '', by: s.by || '', created: s.created || Date.now() };
        this.rules.push(rule);
        item.ruleId = rule.id;
      }
      delete item.repeat;
      this.items.push(item);
    }
  }

  save() {
    writeJson(this.file, { v: 2, items: this.items, rules: this.rules });
  }

  /** Soonest first. */
  list() {
    return [...this.items].sort((a, b) => a.at - b.at);
  }

  get(id) {
    return this.items.find((s) => s.id === String(id)) || null;
  }

  ruleOf(slot) {
    return slot && slot.ruleId ? this.rules.find((r) => r.id === slot.ruleId) || null : null;
  }

  /** Checks a new slot without saving it. Throws a UserError if it can't be booked. */
  check({ type, at, notice = 0, helperSpots = 0 }, now = Date.now(), alsoBooking = []) {
    const kind = SESSION_TYPES[type];
    if (!kind) throw new UserError('Pick a shift or a training session.');
    const start = Number(at);
    if (!Number.isFinite(start)) throw new UserError('Pick a date and time.');
    const mins = Number(notice);
    if (!STARTS_IN.includes(mins)) throw new UserError('Pick when to announce it.');
    const spots = Number(helperSpots);
    if (!Number.isInteger(spots) || spots < 0 || spots > MAX_HELPERS) throw new UserError(`Helper spots must be between 0 and ${MAX_HELPERS}.`);
    if (start - mins * 60_000 < now + 60_000) {
      throw new UserError(mins ? `${shortWhen(start)} is less than ${mins + 1} minutes away, so the ${mins}-minute notice can't go out in time. Pick a later time, a shorter notice, or host it now.` : `${shortWhen(start)} is too soon. Pick a time at least 2 minutes from now, or host it now.`);
    }
    if (start > now + 60 * 86_400_000) throw new UserError('You can book up to 60 days ahead.');
    if (this.items.length + alsoBooking.length >= MAX_SCHEDULED) throw new UserError(`Up to ${MAX_SCHEDULED} slots can be booked at once. Cancel some first.`);
    const clash = [...this.items, ...alsoBooking].find((s) => s.type === type && Math.abs(s.at - start) < 15 * 60_000);
    if (clash) throw new UserError(`There's already a ${kind.label.toLowerCase()} at ${shortWhen(clash.at)}. Leave at least 15 minutes between them.`);
    return { start, mins, spots };
  }

  /** Makes one slot (no checks: callers check first). */
  makeSlot({ type, at, notice, host, helperSpots, note, by, ruleId = null }, now = Date.now()) {
    const who = person(host);
    const item = {
      id: crypto.randomBytes(6).toString('hex'),
      type,
      at,
      notice,
      host: who,
      fixedHost: Boolean(who),
      cohost: null,
      helpers: [],
      helperSpots,
      note: String(note || '').replace(/\s+/g, ' ').trim().slice(0, 150),
      by: String(by).slice(0, 80),
      ruleId,
      announced: false,
      reminded: [],
      created: now,
    };
    this.items.push(item);
    return item;
  }

  /**
   * Books one slot. host = a Roblox account ({ id, name }) or a name, or null with open: true
   * to let staff claim the host spot.
   */
  add({ type, at, notice = 0, host = null, open = false, helperSpots = 0, note = '', by = '' }, now = Date.now()) {
    const { start, mins, spots } = this.check({ type, at, notice, helperSpots }, now);
    const who = open ? null : person(host);
    if (!open && !who) throw new UserError('Who is hosting? Or tick "Let staff claim it".');
    const item = this.makeSlot({ type, at: start, notice: mins, host: who, helperSpots: spots, note, by }, now);
    this.save();
    return item;
  }

  /**
   * Books several times at once (all or nothing). With repeat 'daily' or 'weekly',
   * each time becomes a repeating rule. Returns { slots, rules }.
   */
  addMany({ times, repeat = null, ...rest }, now = Date.now()) {
    const list = [...new Set((Array.isArray(times) ? times : []).map(Number))].filter(Number.isFinite).sort((a, b) => a - b);
    if (!list.length) throw new UserError('Pick at least one date and time.');
    if (list.length > 10) throw new UserError('Up to 10 times at once.');
    const every = repeat === true ? 'weekly' : repeat || null;
    if (every && !REPEATS[every]) throw new UserError('Pick how often it repeats.');
    const open = Boolean(rest.open);
    const who = open ? null : person(rest.host);
    if (!open && !who) throw new UserError('Who is hosting? Or tick "Let staff claim it".');
    const planned = [];
    for (const at of list) {
      this.check({ ...rest, at }, now, planned);
      planned.push({ type: rest.type, at });
    }
    if (!every) {
      const slots = list.map((at) => this.makeSlot({ ...rest, at, notice: Number(rest.notice || 0), host: who, helperSpots: Number(rest.helperSpots || 0) }, now));
      this.save();
      return { slots, rules: [] };
    }
    if (this.rules.length + list.length > MAX_RULES) throw new UserError(`Up to ${MAX_RULES} repeating times. Stop one repeating first.`);
    const sameTime = this.rules.find((r) => r.type === rest.type && list.some((at) => timeOfDay(r.first) === timeOfDay(at) && (r.every === 'daily' || every === 'daily' || new Date(r.first).getDay() === new Date(at).getDay())));
    if (sameTime) throw new UserError(`There's already a ${SESSION_TYPES[rest.type].label.toLowerCase()} repeating ${REPEATS[sameTime.every].label.toLowerCase()} at ${timeOfDay(sameTime.first)}.`);
    const rules = list.map((at) => {
      const rule = { id: crypto.randomBytes(6).toString('hex'), type: rest.type, every, first: at, until: null, notice: Number(rest.notice || 0), host: who, helperSpots: Number(rest.helperSpots || 0), note: String(rest.note || '').replace(/\s+/g, ' ').trim().slice(0, 150), by: String(rest.by || '').slice(0, 80), created: now };
      this.rules.push(rule);
      return rule;
    });
    const before = new Set(this.items.map((s) => s.id));
    this.fillRepeats(now, { quiet: true });
    this.save();
    return { slots: this.list().filter((s) => !before.has(s.id)), rules };
  }

  /**
   * Makes the slots for each repeating rule up to 7 days (daily) or 14 days (weekly) ahead.
   * A slot someone cancelled isn't made again. Returns the new slots.
   */
  fillRepeats(now = Date.now(), { quiet = false } = {}) {
    const made = [];
    for (const rule of this.rules) {
      const step = REPEATS[rule.every];
      const horizon = now + step.ahead * 86_400_000;
      let t = rule.until ? addDays(rule.until, step.days) : rule.first;
      let guard = 0;
      while (t <= horizon && guard++ < 400) {
        const announceAt = t - rule.notice * 60_000;
        const clash = this.items.some((s) => s.type === rule.type && Math.abs(s.at - t) < 15 * 60_000);
        if (announceAt > now + 30_000 && !clash && this.items.length < MAX_SCHEDULED) {
          made.push(this.makeSlot({ type: rule.type, at: t, notice: rule.notice, host: rule.host, helperSpots: rule.helperSpots, note: rule.note, by: rule.by, ruleId: rule.id }, now));
        }
        rule.until = t;
        t = addDays(t, step.days);
      }
    }
    if (made.length && !quiet) this.save();
    return made;
  }

  remove(id) {
    const i = this.items.findIndex((s) => s.id === String(id));
    if (i === -1) return null;
    const [gone] = this.items.splice(i, 1);
    this.save();
    return gone;
  }

  /** Stops a rule repeating and removes its slots that haven't started. Returns { rule, removed }. */
  stopRule(ruleId) {
    const i = this.rules.findIndex((r) => r.id === String(ruleId));
    if (i === -1) return null;
    const [rule] = this.rules.splice(i, 1);
    const removed = this.items.filter((s) => s.ruleId === rule.id);
    this.items = this.items.filter((s) => s.ruleId !== rule.id);
    this.save();
    return { rule, removed };
  }

  /** Which spot (host, cohost, helper) someone has in a slot, or null. */
  roleOf(slot, who) {
    if (samePerson(slot.host, who)) return 'host';
    if (samePerson(slot.cohost, who)) return 'cohost';
    if ((slot.helpers || []).some((h) => samePerson(h, who))) return 'helper';
    return null;
  }

  /** Claims a spot. Returns the slot. */
  claim(id, role, who, now = Date.now()) {
    const slot = this.get(id);
    if (!slot) throw new UserError('That slot has already happened or been cancelled.');
    if (!ROLES[role]) throw new UserError('Pick Host, Co-host or Helper.');
    const me = person(who);
    if (!me) throw new UserError('Who is claiming it?');
    if (slot.at <= now) throw new UserError('That session has already started.');
    const label = SESSION_TYPES[slot.type].label.toLowerCase();
    const mine = this.roleOf(slot, me);
    if (mine) throw new UserError(`You're already the ${ROLES[mine].toLowerCase()} for the ${label} on ${shortWhen(slot.at)}. Unclaim it first to change spots.`);
    if (role === 'host') {
      if (slot.host) throw new UserError(`${slot.host.name} is already hosting the ${label} on ${shortWhen(slot.at)}. Claim the co-host or a helper spot instead.`);
      if (slot.announced) throw new UserError(`The ${label} on ${shortWhen(slot.at)} has already been announced without a host. Use Host now instead.`);
      slot.host = me;
    } else if (role === 'cohost') {
      if (slot.cohost) throw new UserError(`${slot.cohost.name} is already the co-host for the ${label} on ${shortWhen(slot.at)}.`);
      slot.cohost = me;
    } else {
      if (!slot.helperSpots) throw new UserError(`The ${label} on ${shortWhen(slot.at)} has no helper spots.`);
      if (slot.helpers.length >= slot.helperSpots) throw new UserError(`All ${slot.helperSpots} helper spots for the ${label} on ${shortWhen(slot.at)} are taken.`);
      slot.helpers.push(me);
    }
    this.save();
    return slot;
  }

  /** Takes someone out of a slot. Returns the spot they had. */
  unclaim(id, who) {
    const slot = this.get(id);
    if (!slot) throw new UserError('That slot has already happened or been cancelled.');
    const me = person(who);
    const role = me ? this.roleOf(slot, me) : null;
    if (!role) throw new UserError(`${me ? me.name : 'They'} haven't claimed a spot on the ${SESSION_TYPES[slot.type].label.toLowerCase()} on ${shortWhen(slot.at)}.`);
    if (role === 'host') {
      slot.host = null;
      slot.fixedHost = false;
      slot.remindedOpen = false;
    } else if (role === 'cohost') {
      slot.cohost = null;
    } else {
      slot.helpers = slot.helpers.filter((h) => !samePerson(h, me));
    }
    slot.reminded = (slot.reminded || []).filter((k) => k !== personKey(me));
    this.save();
    return { slot, role };
  }

  /** Slots that haven't started yet. */
  upcoming(now = Date.now()) {
    return this.list().filter((s) => s.at > now);
  }
}

/** "Host: Alice_1 · Co-host: open · Helpers: Bob (1 of 2)" */
function teamLine(slot) {
  const parts = [`Host: ${slot.host ? slot.host.name : 'open'}`, `Co-host: ${slot.cohost ? slot.cohost.name : 'open'}`];
  if (slot.helperSpots) parts.push(`Helpers: ${slot.helpers.length ? slot.helpers.map((h) => h.name).join(', ') : 'none yet'} (${slot.helpers.length} of ${slot.helperSpots})`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------- reminders

/**
 * Reminds everyone who claimed a spot that their session starts soon: a Discord DM,
 * and a ping in SESSION_REMINDER_CHANNEL_ID if that's set. Each person is reminded once.
 * Returns { sent: [names], missed: [names] }.
 */
async function sendReminders(ctx, client, slot, now = Date.now()) {
  const label = SESSION_TYPES[slot.type].label;
  const already = new Set(slot.reminded || []);
  const people = claimers(slot).filter((p) => !already.has(personKey(p)));
  if (!people.length) return { sent: [], missed: [] };
  const mins = Math.max(1, Math.round((slot.at - now) / 60_000));
  const unix = Math.floor(slot.at / 1000);
  const where = slot.type === 'training' && ctx.config.trainingUniverseId ? ctx.config.trainingUniverseId : ctx.config.universeId;
  const game = where ? await Promise.resolve().then(() => ctx.roblox.getGame(where)).catch(() => null) : null;
  const gameLink = game && game.rootPlaceId ? `https://www.roblox.com/games/${game.rootPlaceId}` : null;

  const results = [];
  for (const p of people) {
    const discordId = p.discordId || (p.id && ctx.links ? ctx.links.findByRoblox(p.id) : null);
    let dm = false;
    if (discordId) {
      const e = new EmbedBuilder()
        .setColor(SESSION_TYPES[slot.type].color)
        .setTitle(`⏰ Your ${label.toLowerCase()} starts in ${mins} minute${mins === 1 ? '' : 's'}`)
        .setDescription(`You're the **${ROLES[p.role].toLowerCase()}** for the ${label.toLowerCase()} at <t:${unix}:t> (<t:${unix}:R>).${gameLink ? `\n[Join the game](${gameLink})` : ''}`)
        .addFields({ name: 'Team', value: teamLine(slot).slice(0, 1000) })
        .setFooter({ text: "Can't make it? Use /unclaim so someone else can take your spot." });
      if (slot.note) e.addFields({ name: 'Notes', value: slot.note });
      if (p.role === 'host') {
        // Handover notes from the last host (shift tools add-on)
        const sp = require('./staffplus');
        if (sp.C.on(ctx, 'shifttools')) {
          const notes = sp.shifts.latestHandovers(ctx, slot.type);
          if (notes.length) e.addFields({ name: '📝 Handover from the last host', value: sp.shifts.handoverText(notes) });
        }
      }
      dm = Boolean(await require('./outbox').send(client, 'dm', discordId, { embeds: [e] }, { keepMinutes: mins })); // v52.2: sent late rather than never
    }
    results.push({ p, discordId: discordId ? String(discordId) : null, dm });
    slot.reminded = [...(slot.reminded || []), personKey(p)];
  }

  // A ping in the staff channel too, if one is set
  let channelOk = false;
  const mentions = [...new Set(results.filter((r) => r.discordId).map((r) => r.discordId))];
  const channelId = require('./servers').rootOf(ctx).config.sessionReminderChannelId;
  if (channelId && mentions.length && client && client.channels) {
    channelOk = Boolean(await require('./outbox').send(client, 'post', channelId, {
        content: `${mentions.map((id) => `<@${id}>`).join(' ')} your ${label.toLowerCase()} starts <t:${unix}:R> (<t:${unix}:t>). ${teamLine(slot)}`.slice(0, 1900),
        allowedMentions: { users: mentions, parse: [] },
      }, { keepMinutes: mins }));
  }
  const sent = results.filter((r) => r.dm || (channelOk && r.discordId)).map((r) => r.p.name);
  const missed = results.filter((r) => !(r.dm || (channelOk && r.discordId))).map((r) => r.p.name);
  return { sent, missed };
}

// ---------------------------------------------------------------- the 30-second check

/**
 * Called every 30 seconds. For each booked slot:
 *   1. an hour before its announcement, warns the log channel if nobody has claimed host,
 *   2. 20 minutes before the start, reminds everyone who claimed a spot,
 *   3. at its announcement time, announces it in the game and on Discord,
 *   4. once it has started, takes it off the list (repeating rules make the next ones).
 * Returns { announced, skipped, reminded, pinged } (lists) for logs and tests.
 */
async function runDueSessions(ctx, client, now = Date.now()) {
  const store = ctx.schedule;
  if (!store) return { announced: [], skipped: [], reminded: [], pinged: [] };
  store.fillRepeats(now);
  const announced = [];
  const skipped = [];
  const reminded = [];
  const pinged = [];
  for (const item of store.list()) {
    const fireAt = item.at - item.notice * 60_000;
    const label = SESSION_TYPES[item.type].label;

    // 1. Nobody has claimed host yet
    if (!item.host && !item.remindedOpen && !item.announced && fireAt > now && fireAt - now <= 60 * 60_000) {
      item.remindedOpen = true;
      store.save();
      reminded.push(item);
      await postLog(client, ctx.config, buildLogEmbed({ action: `Session: nobody has claimed host for a ${label.toLowerCase()} yet`, target: shortWhen(item.at), by: 'Booked sessions', details: 'Claim it with /claim in Discord, or it will not be announced.', color: COLORS.warn })).catch(() => {});
    }

    // 2. Reminder pings, 20 minutes before the start
    if (now < item.at && now >= item.at - REMINDER_MINUTES * 60_000) {
      const r = await sendReminders(ctx, client, item, now);
      if (r.sent.length || r.missed.length) {
        store.save();
        pinged.push({ id: item.id, ...r });
        await postLog(client, ctx.config, buildLogEmbed({ action: `Session: reminders sent for the ${label.toLowerCase()} at ${timeOfDay(item.at)}`, target: teamLine(item), by: 'Booked sessions', details: `${r.sent.length ? `Reminded: ${r.sent.join(', ')}` : ''}${r.missed.length ? `${r.sent.length ? ' · ' : ''}Couldn't reach (no /verify link, or DMs off): ${r.missed.join(', ')}` : ''}`.slice(0, 1000), color: COLORS.info })).catch(() => {});
      }
    }

    // 3. The announcement
    if (!item.announced && fireAt <= now) {
      let problem = null;
      let partly = '';
      if (now - fireAt > LATE_LIMIT_MS) {
        problem = 'skipped because the bot was offline at the time';
      } else if (!item.host) {
        problem = 'skipped because nobody claimed the host spot';
      } else {
        try {
          // On time: "in 15 minutes". A little late (the bot was busy or just started): the nearest option that's still true.
          const left = Math.max(0, Math.round((item.at - now) / 60_000));
          const startsIn = left >= item.notice ? item.notice : Math.max(...STARTS_IN.filter((m) => m <= left));
          const host = item.host.id ? item.host : item.host.name;
          const sent = await hostSession(ctx, client, { type: item.type, host, startsIn, note: item.note, by: `${item.by} (booked)`, source: 'schedule', team: { cohost: item.cohost, helpers: item.helpers } });
          partly = (sent.problems || []).join(' ');
        } catch (err) {
          if (err.nothingSent && now - fireAt < RETRY_MS) {
            console.warn(`Schedule: couldn't announce the booked ${label.toLowerCase()} yet, trying again: ${err.message}`);
            continue; // still on the list: the next check is in 30 seconds
          }
          problem = err.message;
        }
      }
      item.announced = true;
      item.announceProblem = problem;
      store.save();
      const when = shortWhen(item.at);
      if (problem) {
        skipped.push({ ...item, problem });
        console.warn(`Schedule: booked ${label.toLowerCase()} (${when}) not announced: ${problem}`);
        await postLog(client, ctx.config, buildLogEmbed({ action: `Session: booked ${label.toLowerCase()} not announced`, target: item.host ? `Host: ${item.host.name}` : 'No host', by: `${item.by} (booked)`, details: `${when} · ${problem}`.slice(0, 1000), color: COLORS.warn })).catch(() => {});
      } else {
        announced.push(item);
        console.log(`Schedule: announced the booked ${label.toLowerCase()} hosted by ${item.host.name}.`);
        await postLog(client, ctx.config, buildLogEmbed({ action: `Session: booked ${label.toLowerCase()} announced`, target: `Host: ${item.host.name}`, by: `${item.by} (booked)`, details: `${teamLine(item)}${partly ? `\n⚠️ ${partly}` : ''}`.slice(0, 1000), color: partly ? COLORS.warn : COLORS.info })).catch(() => {});
      }
    }

    // 4. Started: off the list
    if (now >= item.at) store.remove(item.id);
  }
  return { announced, skipped, reminded, pinged };
}

// ---------------------------------------------------------------- end a session

/**
 * Tells the main game and the Discord announcements channel the session is over.
 * host is a Roblox account ({ id, name }) or a name. Returns { game, discord, problems, label, lasted }.
 */
async function endSession(ctx, client, { type, host, by = '', note = '' }) {
  const known = Object.prototype.hasOwnProperty.call(SESSION_TYPES, type);
  const kind = known ? SESSION_TYPES[type] : null;
  const words = known ? END_TEXT[type] : null;
  if (!kind || !words) throw new UserError('Pick a shift or a training session.');
  const last = lastEnded.get(type);
  if (last && Date.now() - last < END_COOLDOWN_MS) throw new UserError(`The ${kind.label.toLowerCase()} was just concluded.`);
  const channelId = require('./servers').rootOf(ctx).config.announcementChannelId;
  const gameOn = Boolean(ctx.cloud && ctx.cloud.configured && ctx.config.universeId);
  if (!channelId && !gameOn) throw new UserError('Set ANNOUNCEMENT_CHANNEL_ID (and ROBLOX_API_KEY for the game) in settings.txt so the bot knows where to announce.');

  const open = ctx.sessionLog ? ctx.sessionLog.openSession(type) : null;
  const concluding = ctx.sessionLog ? ctx.sessionLog.running().filter((x) => x.type === type) : [];
  // How many staff were there (attendance add-on)
  let attended = null;
  if (open && ctx.addons && ctx.addons.enabled('attendance')) {
    const { attendees } = require('./addons/attendance');
    attended = attendees(open, ctx.addons.settings('attendance').minMinutes).length;
  }
  const who = host && host.id ? { id: Number(host.id), name: String(host.name) } : { id: null, name: String((host && host.name) || host || '').trim().slice(0, 40) };
  if (!who.name) throw new UserError('Who hosted it?');
  const started = open ? open.startsAt || open.at : null;
  const length = started && Date.now() > started ? lasted(Date.now() - started) : null;
  const cleanNote = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  const problems = [];
  lastEnded.set(type, Date.now());

  let game = 'off';
  if (gameOn) {
    try {
      const hostInfo = who.id ? { hostUserId: who.id, hostName: who.name, hostDisplayName: who.name } : {};
      await ctx.cloud.publish({ action: 'announce', title: words.gameTitle, text: `${words.game}${cleanNote ? ` ${cleanNote}` : ''}`.slice(0, 200), ...hostInfo });
      game = 'sent';
    } catch (err) {
      game = 'failed';
      problems.push(`Game announcement failed: ${err.message}`);
    }
  }

  let discord = null;
  if (channelId) {
    const channel = client && client.channels ? await client.channels.fetch(channelId).catch(() => null) : null;
    if (!channel || typeof channel.send !== 'function') {
      problems.push("Couldn't find the ANNOUNCEMENT_CHANNEL_ID channel in Discord.");
    } else {
      const me = channel.guild && channel.guild.members ? channel.guild.members.me : null;
      const perms = me && typeof channel.permissionsFor === 'function' ? channel.permissionsFor(me) : null;
      if (perms && !perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        problems.push(`The bot can't post in #${channel.name}. Give its role View Channel, Send Messages and Embed Links there.`);
      } else {
        const profile = who.id ? `https://www.roblox.com/users/${who.id}/profile` : null;
        const shown = who.id ? `@${who.name}` : who.name;
        const e = new EmbedBuilder()
          .setColor(COLORS.neutral)
          .setTitle(words.discordTitle)
          .setDescription(`${words.discord} Hosted by **${escapeMarkdown(shown)}**.`)
          .setTimestamp();
        const fields = [{ name: 'Host', value: profile ? `[${escapeMarkdown(shown).replace(/[[\]]/g, '')}](${profile})` : escapeMarkdown(shown), inline: true }];
        if (length) fields.push({ name: 'Lasted', value: length, inline: true });
        if (attended !== null) fields.push({ name: 'In the game', value: `${attended} player${attended === 1 ? '' : 's'}`, inline: true });
        if (cleanNote) fields.push({ name: 'Notes', value: cleanNote });
        e.addFields(...fields);
        const picture = who.id ? await Promise.resolve().then(() => ctx.roblox.getHeadshot(who.id)).catch(() => null) : null;
        if (picture) e.setThumbnail(picture);
        try {
          const msg = await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
          discord = { url: msg && msg.url ? msg.url : null, channel: channel.name };
        } catch (err) {
          const outbox = require('./outbox');
          const kept = game === 'sent' && outbox.notAnswering(err) && outbox.keep({ kind: 'post', to: String(channelId), payload: { embeds: [e] } }, 180); // v52.2
          problems.push(kept ? "Discord isn't answering, so the Discord post will go out as soon as it is." : `Discord post failed: ${err.message}`);
        }
      }
    }
  }

  if (game !== 'sent' && !discord) {
    lastEnded.delete(type);
    throw new UserError(`Nothing could be announced. ${problems.join(' ')}`.trim());
  }
  // Conclude it (and any older one of the same kind left running)
  if (ctx.sessionLog) for (const s of ctx.sessionLog.running().filter((x) => x.type === type)) ctx.sessionLog.end(s.id);
  // Cafe points for the staff who worked it (shift points add-on)
  let points = [];
  if (ctx.addons && ctx.addons.enabled('shiftpoints')) {
    try {
      // Ghost shifts (shift tools add-on: almost nobody in the game) don't earn points
      const { isGhost } = require('./staffplus/shifts');
      const real = concluding.filter((x) => !isGhost(ctx, x));
      if (real.length < concluding.length) problems.push('No shift points: hardly anyone was in the game (a "ghost shift").');
      points = await require('./addons/attendance').awardShiftPoints(ctx, real);
    } catch (err) {
      problems.push(`Couldn't give shift points: ${err.message}`);
    }
  }
  return { game, discord, problems, label: kind.label, lasted: length, by, attended, points };
}

/** For tests. */
function resetSessions() {
  lastEnded.clear();
}

module.exports = { SessionLog, ScheduleStore, runDueSessions, sendReminders, endSession, nextWeek, addDays, resetSessions, teamLine, shortWhen, timeOfDay, claimers, ROLES, REPEATS, MAX_HELPERS, REMINDER_MINUTES, LATE_LIMIT_MS };
