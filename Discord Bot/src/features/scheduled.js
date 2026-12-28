'use strict';

/**
 * Scheduled announcements: written now, posted later (Discord, in game and/or as
 * the group shout, together). Saved in data/scheduled-announcements.json.
 * Only posted while the bot is running: if it was off at the time, it posts
 * as soon as the bot is back (within 6 hours), otherwise it's marked missed.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { UserError } = require('../errors');

const LATE_LIMIT = 6 * 3_600_000;
const RETRY_FOR = 60 * 60_000; // v52.2: keep trying for an hour

class ScheduledStore {
  constructor(file = path.join(DATA_DIR, 'scheduled-announcements.json')) {
    this.file = file;
    const saved = readJson(file, { items: [] });
    this.items = Array.isArray(saved.items) ? saved.items : [];
  }

  save() {
    // keep everything waiting, plus the last 50 finished
    const waiting = this.items.filter((x) => x.status === 'waiting');
    const done = this.items.filter((x) => x.status !== 'waiting').sort((a, b) => b.at - a.at).slice(0, 50);
    this.items = [...waiting, ...done];
    writeJson(this.file, { items: this.items });
  }

  list() {
    return [...this.items].sort((a, b) => (a.status === 'waiting') === (b.status === 'waiting') ? a.at - b.at : a.status === 'waiting' ? -1 : 1);
  }

  get(id) {
    return this.items.find((x) => x.id === String(id)) || null;
  }

  add({ at, title, message, discord, discordChannelId, guildId, game, universeId, shout, by }, now = Date.now()) {
    const when = Number(at);
    if (!Number.isFinite(when) || when < now + 30_000) throw new UserError('Pick a time at least a minute from now.');
    if (when > now + 60 * 86_400_000) throw new UserError('Pick a time within the next 60 days.');
    const text = String(message || '').trim();
    if (!text) throw new UserError('Type the announcement.');
    if (!discord && !game && !shout) throw new UserError('Tick at least one place to post it.');
    if (game && text.length > 200) throw new UserError('In-game announcements can be up to 200 characters.');
    if (shout && text.length > 255) throw new UserError('Group shouts can be up to 255 characters.');
    if (text.length > 1800) throw new UserError('Keep it under 1800 characters.');
    if (this.items.filter((x) => x.status === 'waiting').length >= 50) throw new UserError('There are already 50 announcements waiting.');
    const item = {
      id: crypto.randomBytes(5).toString('hex'),
      at: when,
      title: String(title || '').trim().slice(0, 200),
      message: text,
      discord: Boolean(discord),
      discordChannelId: discordChannelId ? String(discordChannelId) : '',
      guildId: guildId ? String(guildId) : '',
      game: Boolean(game),
      universeId: universeId ? String(universeId) : '',
      shout: Boolean(shout),
      by,
      created: now,
      status: 'waiting',
      results: [],
    };
    this.items.push(item);
    this.save();
    return item;
  }

  cancel(id) {
    const item = this.get(id);
    if (!item || item.status !== 'waiting') throw new UserError('That announcement has already gone out or been cancelled.');
    item.status = 'cancelled';
    this.save();
    return item;
  }

  /**
   * Posts everything that's due. `post(item, part)` does one part ('discord' | 'game' | 'shout')
   * and returns a message, or throws.
   */
  async runDue(post, now = Date.now()) {
    const due = this.items.filter((x) => x.status === 'waiting' && x.at <= now);
    for (const item of due) {
      if (now - item.at > LATE_LIMIT) {
        item.status = 'missed';
        item.results = ['The bot was off when this was due, so it was not posted.'];
        continue;
      }
      item.status = 'posting';
      const results = [];
      let ok = 0;
      let again = false;
      for (const part of ['discord', 'game', 'shout']) {
        if (!item[part]) continue;
        if ((item.sentParts || []).includes(part)) { // sent on an earlier try
          ok += 1;
          results.push('Already sent.');
          continue;
        }
        try {
          results.push(await post(item, part));
          ok += 1;
          item.sentParts = [...(item.sentParts || []), part];
        } catch (err) {
          // v52.2: Discord or Roblox isn't answering: try again (it used to be given up on straight away).
          // "Timed out" or "one of the games got it" may have worked, so those aren't repeated.
          if ((err.later || require('../outbox').notAnswering(err)) && !err.partly && !/timed out/i.test(err.message)) again = true;
          results.push(`${part === 'discord' ? 'Discord' : part === 'game' ? 'In game' : 'Group shout'}: ${err.message}`);
        }
      }
      item.results = results;
      if (again && now - item.at < RETRY_FOR) {
        item.status = 'waiting';
        continue;
      }
      item.status = ok === [item.discord, item.game, item.shout].filter(Boolean).length ? 'posted' : ok ? 'partly posted' : 'failed';
      item.postedAt = now;
    }
    if (due.length) this.save();
    return due;
  }
}

module.exports = { ScheduledStore };
