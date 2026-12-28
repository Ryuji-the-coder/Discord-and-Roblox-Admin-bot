'use strict';

/**
 * Add-ons: shift attendance and quotas, and cafe points for working shifts.
 *
 * While a shift or training is running, every 2 minutes the bot looks at who is in
 * the game (GameModeration's live player lists) and adds the time to that session's
 * attendance in the session log.
 */

const crypto = require('node:crypto');
const { liveServers } = require('../liveServers');
const { SESSION_TYPES } = require('../hosting');

const GIFT_STORE = 'CafePointGifts_v1'; // must match PointsAndRanks
const WEEK = 7 * 86_400_000;

/** Which game a session happens in. */
function sessionUniverse(ctx, type) {
  return String(type === 'training' && ctx.config.trainingUniverseId ? ctx.config.trainingUniverseId : ctx.config.universeId);
}

/** Notes who is in the game for each running session. Returns how many sessions were updated. */
async function sampleAttendance(ctx, now = Date.now()) {
  if (!ctx.addons.enabled('attendance') && !ctx.addons.enabled('shiftpoints')) return 0;
  if (!ctx.sessionLog || !ctx.cloud || !ctx.cloud.configured) return 0;
  const running = ctx.sessionLog.running(now).filter((s) => (s.startsAt || s.at) <= now);
  if (!running.length) return 0;
  const live = await liveServers(ctx);
  let updated = 0;
  for (const s of running) {
    const game = live.games.find((g) => g.universeId === sessionUniverse(ctx, s.type));
    if (!game) continue;
    const start = s.startsAt || s.at;
    const since = Math.max(start, s.lastSample || start);
    const minutes = Math.min(5, Math.max(0, (now - since) / 60_000));
    s.lastSample = now;
    s.attendance = s.attendance || {};
    for (const server of game.servers) {
      for (const p of server.players) {
        const a = s.attendance[p.id] || { name: p.name, minutes: 0, first: now };
        a.name = p.name;
        a.minutes = Math.round((a.minutes + minutes) * 10) / 10;
        a.last = now;
        s.attendance[p.id] = a;
      }
    }
    updated += 1;
  }
  if (updated) ctx.sessionLog.save();
  return updated;
}

let staffCache = { at: 0, key: '', list: null };
/** Group members whose rank is in the staff range: [{ id, name, rank, roleName }]. Cached 10 minutes. */
async function staffList(ctx, { fresh = false } = {}) {
  const s = ctx.addons.settings('attendance');
  const key = `${s.staffMinRank}-${s.staffMaxRank}`;
  if (!fresh && staffCache.list && staffCache.key === key && Date.now() - staffCache.at < 600_000) return staffCache.list;
  const roles = (await ctx.roblox.getRoles()).filter((r) => r.rank >= s.staffMinRank && r.rank <= s.staffMaxRank);
  const list = [];
  let partial = false;
  for (const r of roles) {
    const { members, more } = await ctx.roblox.listRoleMembers(r.id);
    if (more) partial = true;
    for (const m of members) list.push({ id: Number(m.userId), name: m.username, rank: r.rank, roleName: r.name });
  }
  list.partial = partial;
  staffCache = { at: Date.now(), key, list };
  return list;
}

/**
 * The last 7 days for each staff member: sessions attended or hosted, minutes in game,
 * and whether they met the quota. Returns { rows, quota, since, partial }.
 */
async function weeklyReport(ctx, now = Date.now()) {
  const s = ctx.addons.settings('attendance');
  const since = now - WEEK;
  const staff = await staffList(ctx);
  const sessions = (ctx.sessionLog ? ctx.sessionLog.items : []).filter((x) => x.at >= since);
  const rows = staff.map((p) => {
    let count = 0;
    let hosted = 0;
    let minutes = 0;
    for (const x of sessions) {
      const a = x.attendance && x.attendance[p.id];
      const isHost = x.host && Number(x.host.id) === p.id;
      if (isHost) hosted += 1;
      if (a) minutes += a.minutes;
      if (isHost || (a && a.minutes >= s.minMinutes)) count += 1;
    }
    const leave = ctx.loa ? ctx.loa.activeFor(p.id, since, now) : null;
    let status = 'none';
    if (s.weeklyQuota > 0) status = count >= s.weeklyQuota ? 'met' : leave ? 'leave' : 'short';
    return { id: p.id, name: p.name, rank: p.rank, roleName: p.roleName, sessions: count, hosted, minutes: Math.round(minutes), status, leave: leave ? { until: leave.end, reason: leave.reason } : null };
  });
  rows.sort((a, b) => b.sessions - a.sessions || b.minutes - a.minutes || a.name.localeCompare(b.name));
  return { rows, quota: s.weeklyQuota, minMinutes: s.minMinutes, since, partial: Boolean(staff.partial) };
}

/** Who attended a session for long enough: [{ id, name, minutes }]. */
function attendees(session, minMinutes) {
  return Object.entries(session.attendance || {})
    .map(([id, a]) => ({ id: Number(id), name: a.name, minutes: a.minutes }))
    .filter((a) => a.minutes >= minMinutes)
    .sort((a, b) => b.minutes - a.minutes);
}

/** Gives cafe points: saved for the game to pick up, and the game is told straight away. */
/** v52.2: `later`: if Roblox isn't answering, the bot keeps the points and gives them when it is (up to 3 days). */
async function giftPoints(ctx, userId, amount, reason, { later = false } = {}) {
  const id = `${userId}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  try {
    await ctx.cloud.setDataStoreText(ctx.config.universeId, GIFT_STORE, id, JSON.stringify({ amount, reason: String(reason).slice(0, 80), at: Math.floor(Date.now() / 1000) }));
  } catch (err) {
    const outbox = require('../outbox');
    if (!later || !outbox.notAnswering(err) || !outbox.keep({ kind: 'points', to: String(userId), amount, reason: String(reason).slice(0, 80) }, 3 * 1440)) throw err;
    return id;
  }
  await ctx.cloud.publish({ action: 'pointsgift', userId: Number(userId) }).catch(() => {});
  return id;
}

/**
 * After sessions are concluded: gives points to staff who were there (add-on: shiftpoints).
 * Returns [{ id, name, points }] (empty if the add-on is off).
 */
async function awardShiftPoints(ctx, sessions) {
  if (!ctx.addons.enabled('shiftpoints') || !ctx.cloud || !ctx.cloud.configured || !ctx.config.universeId) return [];
  const p = ctx.addons.settings('shiftpoints');
  const a = ctx.addons.settings('attendance');
  const given = new Map();
  for (const session of sessions) {
    const base = session.type === 'training' ? p.trainingPoints : p.shiftPoints;
    const people = attendees(session, p.minMinutes);
    if (session.host && session.host.id && !people.some((x) => x.id === Number(session.host.id))) people.push({ id: Number(session.host.id), name: session.host.name, minutes: 0 });
    for (const person of people.slice(0, 60)) {
      if (p.staffOnly) {
        let m;
        try {
          m = await ctx.roblox.getMembership(person.id);
        } catch (err) {
          // v52.2: Roblox isn't answering: check their rank and give the points later (they used to get nothing)
          const outbox = require('../outbox');
          const isHostToo = session.host && Number(session.host.id) === person.id;
          const due = base + (isHostToo ? p.hostBonus : 0);
          if (due > 0 && outbox.notAnswering(err)) outbox.keep({ kind: 'points', to: String(person.id), amount: due, reason: `${isHostToo ? 'Hosted' : 'Worked'}: ${(SESSION_TYPES[session.type] || {}).label || 'Session'}`, ranks: [a.staffMinRank, a.staffMaxRank] }, 3 * 1440);
          continue;
        }
        if (!m || m.rank < a.staffMinRank || m.rank > a.staffMaxRank) continue;
      }
      const isHost = session.host && Number(session.host.id) === person.id;
      const points = base + (isHost ? p.hostBonus : 0);
      if (points <= 0) continue;
      const label = (SESSION_TYPES[session.type] || {}).label || 'Session';
      try {
        await giftPoints(ctx, person.id, points, `${isHost ? 'Hosted' : 'Worked'}: ${label}`, { later: true });
        const prev = given.get(person.id);
        given.set(person.id, { id: person.id, name: person.name, points: (prev ? prev.points : 0) + points });
      } catch (err) {
        console.warn(`[shift points] Couldn't give points to ${person.name}: ${err.message}`);
      }
    }
  }
  return [...given.values()];
}

module.exports = { GIFT_STORE, sampleAttendance, staffList, weeklyReport, attendees, giftPoints, awardShiftPoints, sessionUniverse };
