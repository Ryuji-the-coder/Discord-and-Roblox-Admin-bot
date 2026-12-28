'use strict';

/**
 * Drop 2 (bot side): the live cafe board, "customers waiting" alerts and orders per day,
 * from what the CafeExtras game script saves.
 */

const C = require('../staffplus/common');
const { ms } = require('./store');

const { esc, DAY } = C;
const LIVE_STORE = 'AdminBot_Live';
const ORDERS_STORE = 'AdminBot_Orders';
const PRACTICE_STORE = 'AdminBot_Practice';

const parse = (v) => {
  if (v && typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

/** Every running server's live report (newer than 3 minutes), across all games. */
async function readLive(root, now = Date.now()) {
  if (!root.cloud || !root.cloud.configured) return [];
  const { universes } = require('../extras/community');
  const out = [];
  for (const u of universes(root)) {
    const ids = await root.cloud.listDataStoreEntryIds(u, LIVE_STORE, { maxPages: 2 }).catch((err) => {
      if (require('../outbox').notAnswering(err)) throw err; // v52.2: "can't tell" isn't "nobody is in the cafe"
      return [];
    });
    for (const id of ids.slice(0, 50)) {
      const v = parse(await root.cloud.getDataStoreText(u, LIVE_STORE, id).catch(() => null));
      if (!v || !v.updated || now - v.updated * 1000 > 3 * 60_000) continue;
      out.push({ universe: u, jobId: id, ...v });
    }
  }
  return out;
}

function liveText(servers) {
  const open = servers.filter((s) => !s.private);
  if (!open.length) return '☕ Nobody is in the cafe right now.';
  const players = open.reduce((t, s) => t + (s.players || 0), 0);
  const staff = open.reduce((t, s) => t + (s.staff || []).length, 0);
  const waiting = open.reduce((t, s) => t + (s.waiting || 0), 0);
  const lines = [`**${players}** player${players === 1 ? '' : 's'} · **${staff}** staff · **${waiting}** order${waiting === 1 ? '' : 's'} waiting`, ''];
  open.sort((a, b) => (b.players || 0) - (a.players || 0)).slice(0, 8).forEach((s, i) => {
    const join = s.placeId ? ` · [join](https://www.roblox.com/games/start?placeId=${s.placeId}&gameInstanceId=${s.jobId})` : '';
    const wait = s.waiting ? ` · ⏳ ${s.waiting} waiting${s.oldestWait ? ` (longest ${Math.floor(s.oldestWait / 60)}m)` : ''}${s.waitAlert ? ' ⚠️' : ''}` : '';
    lines.push(`**Server ${i + 1}:** ${s.players} player${s.players === 1 ? '' : 's'}${wait}${join}`);
    const team = (s.staff || []).map((p) => `${esc(p.name)} (${p.orders} order${p.orders === 1 ? '' : 's'})`);
    lines.push(team.length ? `👥 ${team.join(', ')}` : '👥 No staff');
  });
  return lines.join('\n').slice(0, 4000);
}

/** Updates the live board message and sends "customers waiting" alerts. */
async function updateLive(ctx, client, now = Date.now(), servers = null) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('livecafe')) return null;
  const s = root.addons.settings('livecafe');
  const list = servers || (await readLive(root, now).catch(() => null));
  if (!list) return null; // Roblox isn't answering: leave the board as it is
  const store = ms(ctx);
  // The board
  if (s.channelId) {
    const payload = { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('☕ Live in the cafe').setDescription(liveText(list)).setFooter({ text: 'Updates every minute' }).setTimestamp(now)] };
    const b = store.boards.live || {};
    const edited = b.messageId && b.channelId === s.channelId ? await C.editPosted(client, b.channelId, b.messageId, payload) : false;
    if (edited === false) { // null = Discord isn't answering (v52.2: that used to post a second board)
      const msg = await C.post(client, s.channelId, payload);
      if (msg) {
        store.boards.live = { channelId: s.channelId, messageId: msg.id };
        store.save();
      }
    }
  }
  // Customers waiting too long
  const slow = list.filter((x) => x.waitAlert && !x.private);
  let alerted = false;
  if (slow.length && s.alertChannelId && now - (store.done.liveAlertAt || 0) > s.cooldown * 60_000) {
    store.done.liveAlertAt = now;
    store.save();
    const people = C.sp(ctx).people || {};
    const mentions = Object.entries(people).filter(([, p]) => p.oncall).map(([k]) => C.discordOf(root, k)).filter(Boolean).slice(0, 20);
    const waiting = slow.reduce((t, x) => t + x.waiting, 0);
    const longest = Math.max(...slow.map((x) => x.oldestWait || 0));
    await C.post(client, s.alertChannelId, {
      content: [s.roleId ? `<@&${s.roleId}>` : '', ...mentions.map((d) => `<@${d}>`)].filter(Boolean).join(' ') || undefined,
      embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle('⏳ Customers are waiting!').setDescription(`**${waiting}** order${waiting === 1 ? '' : 's'} waiting, the longest for **${Math.floor(longest / 60)} minutes**. If you're free, hop in and help the kitchen!${slow[0].placeId ? `\n\n[Join the busiest server](https://www.roblox.com/games/start?placeId=${slow[0].placeId}&gameInstanceId=${slow[0].jobId})` : ''}`)],
      allowedMentions: { users: mentions, roles: s.roleId ? [s.roleId] : [], parse: [] },
    }, { keep: 10 });
    alerted = true;
  }
  return { servers: list.length, alerted };
}

/** Orders per day for the last n days, from CafeExtras (read at most every 30 minutes). */
async function ordersByDay(ctx, n = 14, now = Date.now()) {
  const root = C.rootOf(ctx);
  const store = ms(ctx);
  const cache = store.ordersCache;
  if (cache && now - cache.at < 30 * 60_000 && cache.days && cache.days.length === n && cache.everyone) return cache;
  if (!root.cloud || !root.cloud.configured) return null;
  const { universes } = require('../extras/community');
  const days = [];
  const staff = {}; // the last 7 days
  const everyone = {}; // v52.2: all n days (staff of the month and the inactive check need more than a week)
  let failed = 0;
  // v50.1: read all the days at once (one after another took several seconds)
  const games = universes(root);
  const keys = [];
  for (let i = n - 1; i >= 0; i--) keys.push([i, new Date(now - i * DAY).toISOString().slice(0, 10)]); // the game uses UTC dates
  const texts = await Promise.all(keys.map(([, key]) => Promise.all(games.map((u) => root.cloud.getDataStoreText(u, ORDERS_STORE, key).catch((err) => { if (require('../outbox').notAnswering(err)) failed += 1; return null; })))));
  for (const [k, [i, key]] of keys.entries()) {
    let paid = 0;
    let done = 0;
    for (const text of texts[k]) {
      const v = parse(text);
      if (!v) continue;
      paid += Number(v.paid) || 0;
      done += Number(v.done) || 0;
      for (const [id, s] of Object.entries(v.staff || {})) {
        for (const to of i < 7 ? [staff, everyone] : [everyone]) {
          const x = (to[id] = to[id] || { id: Number(id), name: s.n, orders: 0 });
          x.orders += (Number(s.p) || 0) + (Number(s.c) || 0);
          x.name = s.n || x.name;
        }
      }
    }
    days.push({ day: key, paid, done });
  }
  const all = Object.values(staff).sort((a, b) => b.orders - a.orders);
  const result = { at: now, days, top: all.slice(0, 10), staff: all, everyone: Object.values(everyone), failed };
  if (!failed) store.ordersCache = result; // an outage isn't remembered as "no orders"
  return result;
}

/** A player's best practice till score. */
async function practiceBest(ctx, robloxId) {
  const root = C.rootOf(ctx);
  if (!root.cloud || !root.cloud.configured) return null;
  const { universes } = require('../extras/community');
  let best = null;
  for (const u of universes(root)) {
    const v = parse(await root.cloud.getDataStoreText(u, PRACTICE_STORE, String(robloxId)).catch(() => null));
    if (v && (!best || v.best > best.best)) best = v;
  }
  return best;
}

module.exports = { readLive, liveText, updateLive, ordersByDay, practiceBest, LIVE_STORE, ORDERS_STORE };
