'use strict';

/** v35 game: scheduled server restarts with warnings, and staff-only mode. */

const C = require('../staffplus/common');
const { UserError } = require('../errors');
const { ps, newId } = require('./store');
const { SHUTDOWN_PRESETS, COUNTDOWNS } = require('../shutdownPresets');

const { DAY } = C;
const EVENTS_STORE = 'AdminBot_Events';
const WARN_MINUTES = [10, 5, 1];
const BELOW = { 10: 5, 5: 1, 1: 0 }; // each warning is sent while the time left is between it and the next one

// ---------------------------------------------------------------- scheduled restarts

/**
 * v50.1: the next time a daily or weekly booking happens, at the same UK clock time as the first
 * booking (so 18:00 stays 18:00 when the clocks change), and at least a minute from now.
 */
function nextRepeat(r, now = Date.now()) {
  const days = r.repeat === 'daily' ? 1 : 7;
  const hhmm = r.ukTime || C.londonParts(r.at).time;
  let next = C.laterSameUkTime(r.at, days, hhmm);
  for (let i = 0; next < now + 60_000 && i < 400; i++) next = C.laterSameUkTime(next, days, hhmm);
  return next;
}

function scheduleRestart(ctx, { at, universeId = 'main', preset = 'restart', customText = '', seconds = 30, repeat = 'none', by }, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('restarts')) throw new UserError('Switch on the Scheduled restarts add-on first.');
  const when = Number(at);
  if (!Number.isFinite(when) || when < now + 60_000) throw new UserError('Pick a time at least a minute from now.');
  if (when > now + 60 * DAY) throw new UserError('Pick a time within the next 60 days.');
  if (preset !== 'custom' && !SHUTDOWN_PRESETS.some((p) => p.key === preset)) throw new UserError('Pick a message for players.');
  if (preset === 'custom' && !String(customText || '').trim()) throw new UserError('Type the message players will see.');
  if (!COUNTDOWNS.includes(Number(seconds))) throw new UserError('Pick a countdown.');
  if (!['none', 'daily', 'weekly'].includes(repeat)) throw new UserError('Pick how often it repeats.');
  const store = ps(root);
  if (store.restarts.filter((r) => !r.done).length >= 20) throw new UserError('You can have up to 20 restarts booked.');
  const item = { id: newId(), at: when, ukTime: C.londonParts(when).time, universeId: String(universeId || 'main'), preset, customText: String(customText || '').trim().slice(0, 200), seconds: Number(seconds), repeat, warned: [], by: String(by || ''), done: false, created: now };
  store.restarts.push(item);
  store.save();
  return item;
}

function cancelRestart(ctx, id) {
  const store = ps(ctx);
  const r = store.restarts.find((x) => x.id === String(id) && !x.done);
  if (!r) throw new UserError('That restart has already happened or was cancelled.');
  r.done = true;
  r.cancelled = true;
  store.save();
  return r;
}

/** Sends warnings and runs restarts that are due. runAction is dashboard.runAction. */
async function runRestarts(ctx, client, runAction, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('restarts') || !root.cloud || !root.cloud.configured) return [];
  const s = root.addons.settings('restarts');
  const store = ps(root);
  const did = [];
  let changed = false;
  for (const r of store.restarts.filter((x) => !x.done)) {
    const left = r.at - now;
    // warnings: 10, 5 and 1 minute before (only ones not already passed when it was booked)
    for (const m of WARN_MINUTES) {
      if (r.warned.includes(m) || left > m * 60_000 || left <= BELOW[m] * 60_000) continue;
      r.warned.push(m);
      const text = `The cafe servers restart in ${m} minute${m === 1 ? '' : 's'}. Finish your orders and rejoin straight after!`;
      const ids = r.universeId === 'all' ? root.config.gameUniverseIds || [] : [r.universeId === 'main' ? root.config.universeId : r.universeId];
      for (const u of ids) await root.cloud.publish({ action: 'announce', title: 'Restart coming up', text }, u).catch(() => {});
      if (m === 10 && s.discordChannelId) await C.post(client, s.discordChannelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setDescription(`🔄 The cafe servers restart <t:${Math.floor(r.at / 1000)}:R>. Rejoin straight after!`)] });
      did.push(`warn${m}:${r.id}`);
    }
    if (left > 0) continue;
    changed = true;
    if (left < -15 * 60_000) {
      r.done = true; // the bot was off at that time: don't restart late
      r.missed = true;
    } else {
      try {
        await runAction(root, client, { action: 'gameshutdown', universeId: r.universeId, preset: r.preset, customText: r.customText, seconds: r.seconds, reason: `Scheduled restart (booked by ${r.by})` }, { name: 'Scheduled restart', perms: ['shutdown'] });
        r.ran = now;
        did.push(`restart:${r.id}`);
      } catch (err) {
        r.error = err.message;
        console.warn(`[scheduled restarts] ${err.message}`);
      }
      r.done = true;
    }
    if (r.repeat !== 'none') {
      const next = nextRepeat(r, now);
      store.restarts.push({ ...r, id: newId(), at: next, ukTime: r.ukTime || C.londonParts(r.at).time, warned: [], done: false, ran: undefined, error: undefined, missed: undefined, created: now });
    }
  }
  if (did.length || changed) store.save();
  return did;
}

// ---------------------------------------------------------------- staff-only mode

/** Locks or unlocks every game: only group ranks at or above minRank can join while locked. */
async function setLock(ctx, client, { on, by, message = '' }) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('stafflock')) throw new UserError('Switch on the Staff-only mode add-on first.');
  if (!root.cloud || !root.cloud.configured) throw new UserError('Staff-only mode needs ROBLOX_API_KEY in settings.txt.');
  const s = root.addons.settings('stafflock');
  if (on && !(Number(s.minRank) > 0)) throw new UserError('Set the lowest staff rank in the Staff-only mode add-on first.');
  const text = String(message || '').trim().slice(0, 150) || s.message || 'The cafe is closed to customers for a moment while staff get things ready. Please come back soon!';
  const value = on ? { on: true, minRank: Number(s.minRank), groupId: Number(root.config.groupId), text, since: Math.floor(Date.now() / 1000), by: String(by || '') } : { on: false, since: Math.floor(Date.now() / 1000) };
  const { universes } = require('../extras/community');
  const problems = [];
  for (const u of universes(root)) {
    await root.cloud.setDataStoreValue(u, EVENTS_STORE, 'lock', value).catch((err) => problems.push(err.message));
    await root.cloud.publish({ action: 'lock', ...value, kickNow: Boolean(on && s.kickNow) }, u).catch((err) => problems.push(err.message));
  }
  if (problems.length && problems.length >= universes(root).length * 2) throw new UserError(`The game didn't get the message: ${problems[0]}`);
  const store = ps(root);
  store.lock = { ...value, at: Date.now() };
  store.save();
  const { postLog, buildLogEmbed } = require('../util');
  await postLog(client, root.config, buildLogEmbed({ action: on ? 'Game set to staff only' : 'Game open to everyone again', target: 'Every game', by: String(by), details: on ? `Rank ${s.minRank} and above can join.${s.kickNow ? ' Customers in the game were sent out.' : ''}` : undefined, color: on ? C.COLORS.warn : C.COLORS.ok })).catch(() => {});
  return store.lock;
}

// ---------------------------------------------------------------- v50: scheduled staff-only mode

/** Books staff-only mode to switch on or off at a time (once, every day or every week). */
function scheduleLock(ctx, { at, on, message = '', repeat = 'none', by }, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('stafflock')) throw new UserError('Switch on the Staff-only mode add-on first.');
  const when = Number(at);
  if (!Number.isFinite(when) || when < now + 60_000) throw new UserError('Pick a time at least a minute from now.');
  if (when > now + 60 * DAY) throw new UserError('Pick a time within the next 60 days.');
  if (!['none', 'daily', 'weekly'].includes(repeat)) throw new UserError('Pick how often it repeats.');
  const store = ps(root);
  if (!Array.isArray(store.locks)) store.locks = [];
  if (store.locks.filter((r) => !r.done).length >= 20) throw new UserError('You can have up to 20 staff-only changes booked.');
  const item = { id: newId(), at: when, ukTime: C.londonParts(when).time, on: Boolean(on), message: String(message || '').trim().slice(0, 150), repeat, by: String(by || ''), done: false, created: now };
  store.locks.push(item);
  store.save();
  return item;
}

function cancelLock(ctx, id) {
  const store = ps(ctx);
  const r = (store.locks || []).find((x) => x.id === String(id) && !x.done);
  if (!r) throw new UserError('That has already happened or was cancelled.');
  r.done = true;
  r.cancelled = true;
  store.save();
  return r;
}

/** Switches staff-only mode on or off when a booking is due. */
async function runLocks(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  const store = ps(root);
  if (!Array.isArray(store.locks) || !store.locks.some((x) => !x.done)) return [];
  if (!root.addons.enabled('stafflock')) return [];
  const did = [];
  for (const r of store.locks.filter((x) => !x.done && x.at <= now)) {
    if (now - r.at > 15 * 60_000) {
      r.missed = true; // the bot was off at that time
    } else {
      try {
        await setLock(root, client, { on: r.on, by: `${r.by} (booked)`, message: r.message });
        r.ran = now;
        did.push(`${r.on ? 'lock' : 'unlock'}:${r.id}`);
      } catch (err) {
        r.error = err.message;
        console.warn(`[scheduled staff-only] ${err.message}`);
      }
    }
    r.done = true;
    if (r.repeat !== 'none') {
      const next = nextRepeat(r, now);
      store.locks.push({ ...r, id: newId(), at: next, ukTime: r.ukTime || C.londonParts(r.at).time, done: false, ran: undefined, error: undefined, missed: undefined, created: now });
    }
  }
  store.locks = store.locks.filter((r) => !r.done || r.at > now - 30 * DAY).slice(-200);
  store.save();
  return did;
}

module.exports = { scheduleRestart, cancelRestart, runRestarts, setLock, scheduleLock, cancelLock, runLocks, nextRepeat, WARN_MINUTES };
