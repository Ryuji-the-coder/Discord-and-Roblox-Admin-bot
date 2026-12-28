'use strict';

/**
 * v52.2: messages (and cafe points) that couldn't be sent because Discord or Roblox wasn't answering.
 * They're kept in data/outbox.json and tried again every minute until they arrive or are too old to matter.
 * Only used for things the bot sends once: a "missing permission" or "unknown channel" answer is never retried.
 */

const path = require('node:path');
const crypto = require('node:crypto');
const { DATA_DIR } = require('./listStore');
const { readJson, writeJson } = require('./jsonFile');

let file = path.join(DATA_DIR, 'outbox.json');
const MAX = 300;
let items = null;

function load() {
  if (!items) {
    const saved = readJson(file, { items: [] });
    items = saved && Array.isArray(saved.items) ? saved.items.filter((x) => x && x.kind && x.to && x.until) : [];
  }
  return items;
}

function save() {
  try {
    writeJson(file, { items });
  } catch (err) {
    console.warn(`[waiting messages] Couldn't save the list: ${err.message}`); // still kept until the bot restarts
  }
}

/** Is this "not answering right now" (try again later) rather than "no" (it never will work)? */
function notAnswering(err) {
  if (!err || typeof err !== 'object') return false;
  const status = Number(err.status) || 0;
  if (status) return status >= 500 || status === 429;
  if (/^Couldn't reach Roblox|Roblox is having problems/.test(String(err.message || ''))) return true;
  if (typeof err.code === 'number') return false; // an answer from Discord
  if (/^(E[A-Z_]{4,}|UND_ERR)/.test(String(err.code || ''))) return true;
  if (/^(AbortError|TimeoutError|ConnectTimeoutError|SocketError)$/.test(String(err.name || ''))) return true;
  if (/fetch failed|other side closed|socket hang up|timed out|token to be set/i.test(String(err.message || ''))) return true;
  return err.cause ? notAnswering(err.cause) : false;
}

/** Keeps something to try again for `minutes`. True if it was kept. */
function keep(item, minutes, now = Date.now()) {
  load();
  let data;
  try {
    data = JSON.parse(JSON.stringify({ ...item, payload: item.payload ? { ...item.payload, files: undefined } : undefined })); // builders become plain data; files can't wait
  } catch {
    return false;
  }
  items.push({ ...data, id: crypto.randomBytes(5).toString('hex'), at: now, until: now + minutes * 60_000 });
  if (items.length > MAX) items = items.slice(-MAX);
  save();
  return true;
}

/** What each kind does. Throws if it didn't work. */
const DO = {
  async post(client, x) {
    const ch = await client.channels.fetch(String(x.to));
    if (!ch || typeof ch.send !== 'function') return null;
    return ch.send({ allowedMentions: { parse: [] }, ...x.payload });
  },
  async dm(client, x) {
    const user = await client.users.fetch(String(x.to));
    if (!user || typeof user.send !== 'function') return null;
    return user.send(x.payload);
  },
  async edit(client, x) {
    const ch = await client.channels.fetch(String(x.to));
    const msg = ch && ch.messages ? await ch.messages.fetch(String(x.messageId)) : null;
    return msg ? msg.edit(x.payload) : null;
  },
  async role(client, x) {
    const guild = client.guilds.cache.get(String(x.guildId));
    if (!guild) throw Object.assign(new Error('not ready'), { code: 'ENOTREADY' });
    const m = await guild.members.fetch(String(x.to));
    return m.roles.add(String(x.roleId), x.why || undefined);
  },
  async deletechannel(client, x) {
    const ch = await client.channels.fetch(String(x.to));
    return ch && typeof ch.delete === 'function' ? ch.delete(x.why || undefined) : null;
  },
  async points(client, x, ctx) {
    if (!ctx || !ctx.cloud || !ctx.cloud.configured) throw Object.assign(new Error('not ready'), { code: 'ENOTREADY' });
    if (x.ranks) { // only staff get these, and their rank couldn't be checked at the time
      const m = await ctx.roblox.getMembership(Number(x.to));
      if (!m || m.rank < x.ranks[0] || m.rank > x.ranks[1]) return null;
    }
    return require('./addons/attendance').giftPoints(ctx, Number(x.to), x.amount, x.reason);
  },
};

/**
 * Sends a post or DM now. Returns the message, or null if it couldn't.
 * keepMinutes > 0: if Discord isn't answering, it's kept and sent when it is (up to that long).
 */
async function send(client, kind, to, payload, { keepMinutes = 0 } = {}) {
  if (!to || !client) return null;
  const item = { kind, to: String(to), payload: typeof payload === 'string' ? { content: payload } : payload };
  try {
    return (await DO[kind](client, item)) || null;
  } catch (err) {
    if (keepMinutes > 0 && notAnswering(err)) keep(item, keepMinutes);
    return null;
  }
}

/** Tries everything that's waiting. After the first "still not answering", that side waits for next time. */
async function flush(client, ctx = null, now = Date.now()) {
  load();
  if (!items.length) return 0;
  let sent = 0;
  const down = new Set();
  for (const x of [...items]) {
    const side = x.kind === 'points' ? 'Roblox' : 'Discord';
    let done = false;
    if (now > x.until) {
      done = true;
      console.warn(`[waiting messages] Gave up on one from ${new Date(x.at).toLocaleString('en-GB')}: ${side} didn't answer in time.`);
    } else if (!down.has(side)) {
      try {
        if (!DO[x.kind]) throw new Error('unknown kind');
        await DO[x.kind](client, x, ctx);
        sent += 1;
        done = true;
      } catch (err) {
        if (notAnswering(err)) down.add(side);
        else done = true; // a real "no": trying again won't help
      }
    }
    if (done) {
      items = items.filter((y) => y !== x);
      save();
    }
  }
  if (sent) console.log(`[waiting messages] Sent ${sent} that ${sent === 1 ? 'was' : 'were'} waiting.`);
  return sent;
}

const waiting = () => load().length;

/** DMs someone, now or when Discord is back. Returns what to tell the person who pressed the button. */
async function tell(client, userId, payload, minutes = 1440) {
  const before = waiting();
  if (await send(client, 'dm', userId, payload, { keepMinutes: minutes })) return "They've been sent a DM.";
  return waiting() > before ? "Discord isn't answering, so they'll get a DM as soon as it is." : "They couldn't be sent a DM (their DMs are off).";
}

/** For tests: use another file (and forget what's in memory). */
function useFile(f) {
  file = f;
  items = null;
}

module.exports = { send, tell, keep, flush, waiting, notAnswering, useFile };
