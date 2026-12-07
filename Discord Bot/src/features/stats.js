'use strict';

/**
 * Stats for the dashboard's Stats page. Every 10 minutes the bot notes how many
 * people are playing (from the game's live server list, or Roblox's player count),
 * and once a day the game's visits. Kept for 60 days in data/stats.json.
 * Weekly shifts and promotions are worked out from the session log and history.
 */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const KEEP_MS = 60 * 86_400_000;
const DAY = 86_400_000;

class StatsStore {
  constructor(file = path.join(DATA_DIR, 'stats.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.players = Array.isArray(saved.players) ? saved.players : []; // [time, count]
    this.visits = Array.isArray(saved.visits) ? saved.visits : []; // [dayStart, totalVisits]
  }

  save() {
    const cut = Date.now() - KEEP_MS;
    this.players = this.players.filter(([t]) => t >= cut);
    this.visits = this.visits.filter(([t]) => t >= cut - DAY);
    writeJson(this.file, { players: this.players, visits: this.visits });
  }

  addPlayers(count, now = Date.now()) {
    if (!Number.isFinite(count) || count < 0) return;
    this.players.push([now, Math.round(count)]);
    this.save();
  }

  addVisits(total, now = Date.now()) {
    if (!Number.isFinite(total) || total <= 0) return;
    const day = startOfDay(now);
    const last = this.visits[this.visits.length - 1];
    if (last && last[0] === day) last[1] = total;
    else this.visits.push([day, total]);
    this.save();
  }
}

function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfWeek(t) {
  const d = new Date(startOfDay(t));
  const back = (d.getDay() + 6) % 7; // Monday
  d.setDate(d.getDate() - back);
  return d.getTime();
}

/** Takes one player-count sample. */
async function samplePlayers(ctx, now = Date.now()) {
  let count = null;
  try {
    const { liveServers } = require('../liveServers');
    if (ctx.cloud && ctx.cloud.configured) {
      const live = await liveServers(ctx);
      const main = live && Array.isArray(live.games) ? live.games.find((g) => String(g.universeId) === String(ctx.config.universeId)) : null;
      if (main && main.reporting) count = main.servers.reduce((n, sv) => n + (Array.isArray(sv.players) ? sv.players.length : 0), 0);
    }
  } catch {
    count = null;
  }
  let game = null;
  if (ctx.roblox && ctx.config.universeId) game = await ctx.roblox.getGame(ctx.config.universeId).catch(() => null);
  if (count === null && game && Number.isFinite(game.playing)) count = game.playing;
  if (count !== null) ctx.stats.addPlayers(count, now);
  if (game && Number.isFinite(game.visits)) ctx.stats.addVisits(game.visits, now);
  return count;
}

/** Everything the Stats page shows. */
function buildStats(ctx, now = Date.now()) {
  const s = ctx.stats;
  // Average players by hour of day (last 14 days) and the last 7 days, hour by hour
  const hourSums = Array.from({ length: 24 }, () => [0, 0]);
  const cut14 = now - 14 * DAY;
  for (const [t, c] of s.players) {
    if (t < cut14) continue;
    const h = new Date(t).getHours();
    hourSums[h][0] += c;
    hourSums[h][1] += 1;
  }
  const byHour = hourSums.map(([sum, n], h) => ({ label: `${String(h).padStart(2, '0')}:00`, count: n ? Math.round((sum / n) * 10) / 10 : 0 }));
  const days = [];
  for (let i = 13; i >= 0; i -= 1) {
    const start = startOfDay(now) - i * DAY;
    const inDay = s.players.filter(([t]) => t >= start && t < start + DAY).map(([, c]) => c);
    days.push({ label: new Date(start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }), peak: inDay.length ? Math.max(...inDay) : 0, average: inDay.length ? Math.round((inDay.reduce((a, b) => a + b, 0) / inDay.length) * 10) / 10 : 0 });
  }
  const visitsByDay = [];
  for (let i = 1; i < s.visits.length; i += 1) {
    const [t, total] = s.visits[i];
    const [, before] = s.visits[i - 1];
    if (total >= before) visitsByDay.push({ label: new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }), count: total - before });
  }
  // Weekly: shifts/training run, and promotions
  const weeks = [];
  for (let i = 7; i >= 0; i -= 1) {
    const start = startOfWeek(now) - i * 7 * DAY;
    weeks.push({ start, label: new Date(start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), shifts: 0, training: 0, promotions: 0 });
  }
  const weekOf = (t) => weeks.find((w) => t >= w.start && t < w.start + 7 * DAY);
  for (const sess of (ctx.sessionLog && ctx.sessionLog.items) || []) {
    const w = weekOf(sess.at);
    if (w) w[sess.type === 'training' ? 'training' : 'shifts'] += 1;
  }
  for (const entries of Object.values((ctx.history && ctx.history.data) || {})) {
    for (const e of entries) {
      if (!/promot|rank changed/i.test(String(e.action || ''))) continue;
      const w = weekOf(e.at);
      if (w) w.promotions += 1;
    }
  }
  const lastSample = s.players[s.players.length - 1] || null;
  const bestHour = [...byHour].sort((a, b) => b.count - a.count)[0];
  return {
    now: lastSample ? { count: lastSample[1], at: lastSample[0] } : null,
    samples: s.players.filter(([t]) => t >= cut14).length,
    byHour,
    bestHour: bestHour && bestHour.count > 0 ? bestHour.label : null,
    days,
    visitsByDay: visitsByDay.slice(-14),
    weeks: weeks.map(({ start, ...w }) => w),
  };
}

module.exports = { StatsStore, samplePlayers, buildStats, startOfWeek };
