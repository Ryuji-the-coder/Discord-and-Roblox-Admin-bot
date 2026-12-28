'use strict';

/**
 * v42 features (server side): game editors (quiz, rank shop, menu), points,
 * leaderboard seasons, script versions, player counts, cafe stats, staff tools
 * (handbook, peer feedback, demotion suggestions), moderation tools (ban templates,
 * evidence, repeat offenders, ban reminders, mass actions, word filter),
 * the embed builder, mistakes, goals and the daily cafe report.
 */

const fs = require('node:fs');
const path = require('node:path');
const { UserError, plainDiscordError } = require('../errors');
const { DATA_DIR } = require('../listStore');
const { bs, newId } = require('./store');

const DAY = 86_400_000;
const GAME_CONFIG = 'AdminBot_GameConfig'; // must match the game scripts
const LEADERBOARD = 'AdminBot_Leaderboard_v1';
const CAFE_STATS = 'AdminBot_CafeStats_v1';
const EVIDENCE_DIR = path.join(DATA_DIR, 'evidence');

/** The newest version of each game script. The version checker compares against these. */
const SCRIPT_VERSIONS = { GameModeration: 3, AdminPanel: 1, ModCall: 1, PointsAndRanks: 3, CafeExtras: 2, BoosterPerks: 1, GroupOnly: 1, CafeStats: 1 };

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const int = (v, min, max, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const ukDay = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }); // YYYY-MM-DD
const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

function needCloud(ctx) {
  if (!ctx.cloud || !ctx.cloud.configured || !ctx.config.universeId) throw new UserError('Set up the Roblox API key and ROBLOX_UNIVERSE_ID first (START-HERE.md).');
}

/** Saves a setting the game scripts read (AdminBot_GameConfig) and tells running servers. */
async function pushGameConfig(ctx, key, value, universeId = ctx.config.universeId) {
  needCloud(ctx);
  await ctx.cloud.setDataStoreText(universeId, GAME_CONFIG, key, JSON.stringify(value));
  await ctx.cloud.publish({ action: 'gameconfig', key }, universeId).catch(() => {});
}

// ------------------------------------------------------------------ Quiz Centre editor

function cleanQuiz(body) {
  const passMark = int(body.passMark, 1, 50, 8);
  const perQuiz = int(body.perQuiz, 1, 50, 10);
  if (passMark > perQuiz) throw new UserError('The pass mark can\'t be more than the number of questions in each attempt.');
  const mode = body.mode === 'replace' ? 'replace' : 'add';
  const lines = String(body.questions || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 200) throw new UserError('Up to 200 questions.');
  const questions = lines.map((line, i) => {
    const parts = line.split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) throw new UserError(`Question ${i + 1}: write the question, the right answer, then at least one wrong answer, split with |`);
    const [q, a, ...wrong] = parts;
    if (wrong.includes(a)) throw new UserError(`Question ${i + 1}: the right answer is also in the wrong answers.`);
    return { q: q.slice(0, 200), a: a.slice(0, 120), wrong: wrong.slice(0, 3).map((w) => w.slice(0, 120)) };
  });
  if (mode === 'replace' && questions.length < perQuiz) throw new UserError(`To replace the built-in questions you need at least ${perQuiz} (one attempt's worth).`);
  return { passMark, perQuiz, mode, questions, updated: Date.now() };
}

async function saveQuiz(ctx, body, by) {
  const q = cleanQuiz(body);
  const uni = ctx.config.quizUniverseId || ctx.config.universeId;
  await pushGameConfig(ctx, 'quiz', { PassMark: q.passMark, QuestionsPerQuiz: q.perQuiz, Mode: q.mode, Questions: q.questions.map((x, i) => ({ Id: `custom_${i + 1}`, Question: x.q, Answer: x.a, Wrong: x.wrong })) }, uni);
  const store = bs(ctx);
  store.d.quiz = { ...q, by };
  store.save();
  return q;
}

// ------------------------------------------------------------------ Rank Shop and menu editors

function cleanRankShop(body) {
  const lines = String(body.rewards || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 30) throw new UserError('Up to 30 ranks.');
  const rewards = lines.map((line, i) => {
    const m = /^(.+?)\s*[=|:,]\s*(\d+)$/.exec(line);
    if (!m) throw new UserError(`Line ${i + 1}: write the rank number (or name), then = and the cost, e.g. 4 = 200`);
    const rank = /^\d+$/.test(m[1]) ? Number(m[1]) : m[1].slice(0, 50);
    if (typeof rank === 'number' && (rank < 1 || rank > 254)) throw new UserError(`Line ${i + 1}: rank numbers go from 1 to 254.`);
    return { Rank: rank, Cost: Math.min(10_000_000, Number(m[2])) };
  });
  return { rewards, useScript: rewards.length === 0 };
}

async function saveRankShop(ctx, body, by) {
  const r = cleanRankShop(body);
  await pushGameConfig(ctx, 'rankshop', { Rewards: r.rewards });
  const store = bs(ctx);
  store.d.rankshop = { ...r, by, updated: Date.now() };
  store.save();
  return r;
}

function cleanMenu(body) {
  const lines = String(body.items || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 60) throw new UserError('Up to 60 menu items.');
  const items = lines.map((line) => {
    const [name, price, category] = line.split('|').map((x) => x.trim());
    if (!name) throw new UserError('Every line needs an item name.');
    return { name: name.slice(0, 40), price: price && /^\d+(\.\d+)?$/.test(price) ? Number(price) : null, category: (category || '').slice(0, 30) };
  });
  return { items };
}

async function saveMenu(ctx, body, by) {
  const m = cleanMenu(body);
  const universes = [...new Set([ctx.config.universeId, ...(ctx.config.gameUniverseIds || [])].filter(Boolean).map(String))];
  for (const u of universes) await pushGameConfig(ctx, 'menu', { Items: m.items.map((i) => ({ Name: i.name, Price: i.price, Category: i.category })) }, u);
  const store = bs(ctx);
  store.d.menu = { ...m, by, updated: Date.now() };
  store.save();
  return m;
}

// ------------------------------------------------------------------ points and seasons

async function adjustPoints(ctx, userId, amount, reason) {
  needCloud(ctx);
  const n = Math.trunc(Number(amount));
  if (!n || Math.abs(n) > 10_000) throw new UserError('Pick an amount from -10,000 to 10,000 (not 0).');
  return require('../addons/attendance').giftPoints(ctx, userId, n, reason || (n > 0 ? 'Given by staff' : 'Taken by staff'));
}

async function readLeaderboard(ctx) {
  needCloud(ctx);
  let raw = null;
  try { raw = await ctx.cloud.getDataStoreText(ctx.config.universeId, LEADERBOARD, 'top'); } catch (err) { if (err.status !== 404 && !/not.?found|404/i.test(err.message)) throw err; }
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  const season = bs(ctx).d.season;
  const top = v && Array.isArray(v.top) && (!season || v.seasonId === season.id) ? v.top : [];
  return { season, top: top.filter((x) => x && Number(x.id) > 0).map((x) => ({ id: Number(x.id), name: String(x.name || x.id).slice(0, 20), points: Math.max(0, Number(x.points) || 0) })).sort((a, b) => b.points - a.points).slice(0, 50) };
}

async function newSeason(ctx, name, by) {
  needCloud(ctx);
  const season = { id: Date.now().toString(36), name: str(name, 40) || `Season ${new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`, started: Date.now(), by };
  const store = bs(ctx);
  // v52.2: the winners are read and saved before anything is cleared. If Roblox isn't answering, nothing changes.
  const before = await readLeaderboard(ctx);
  const old = { season: store.d.season, pastSeasons: store.d.pastSeasons };
  store.d.pastSeasons = [...(store.d.pastSeasons || []), store.d.season ? { ...store.d.season, ended: Date.now(), top: before.top.slice(0, 10) } : null].filter(Boolean).slice(-12);
  store.d.season = season;
  store.save();
  try {
    await ctx.cloud.setDataStoreText(ctx.config.universeId, LEADERBOARD, 'top', JSON.stringify({ seasonId: season.id, top: [] }));
    await pushGameConfig(ctx, 'season', { Id: season.id, Name: season.name });
  } catch (err) {
    store.d.season = old.season;
    store.d.pastSeasons = old.pastSeasons;
    store.save();
    // put the scores back on the board (best effort; it only matters if clearing it had worked)
    if (old.season) await ctx.cloud.setDataStoreText(ctx.config.universeId, LEADERBOARD, 'top', JSON.stringify({ seasonId: old.season.id, top: before.top })).catch(() => {});
    throw new UserError(`The new season didn't start, so the old one carries on: ${err.message}`);
  }
  return season;
}

// ------------------------------------------------------------------ script versions and player counts

async function scriptReport(ctx) {
  const live = await require('../liveServers').liveServers(ctx, { fresh: true });
  return (live.games || []).map((g) => {
    const seen = {};
    for (const s of g.servers) for (const [k, v] of Object.entries(s.scripts || {})) seen[k] = Math.min(seen[k] ?? v, v);
    const reporting = g.servers.length > 0;
    const scripts = Object.entries(SCRIPT_VERSIONS).map(([name, newest]) => ({ name, newest, have: seen[name] ?? null, old: seen[name] !== undefined && seen[name] < newest }));
    const oldModeration = reporting && g.servers.every((s) => !s.scripts);
    return { universeId: g.universeId, name: g.name, reporting, servers: g.servers.length, scripts, oldModeration };
  });
}

/** Every 10 minutes: players in each game (kept for 30 days). */
async function samplePlayers(ctx, now = Date.now()) {
  if (!ctx.cloud || !ctx.cloud.configured) return null;
  const live = await require('../liveServers').liveServers(ctx, { fresh: true });
  const u = {};
  for (const g of live.games || []) u[g.universeId] = g.servers.reduce((n, s) => n + s.players.length, 0);
  const store = bs(ctx);
  store.d.counts.push({ t: now, u });
  store.d.counts = store.d.counts.filter((c) => now - c.t < 30 * DAY);
  store.save();
  return u;
}

function playerChart(ctx, days = 7, now = Date.now()) {
  const list = bs(ctx).d.counts.filter((c) => now - c.t < days * DAY);
  const total = list.map((c) => ({ t: c.t, n: Object.values(c.u).reduce((a, b) => a + b, 0) }));
  // busiest hours (UK time): average players for each day and hour
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ s: 0, c: 0 })));
  for (const p of total) {
    const d = new Date(new Date(p.t).toLocaleString('en-US', { timeZone: 'Europe/London' }));
    const cell = grid[(d.getDay() + 6) % 7][d.getHours()];
    cell.s += p.n;
    cell.c += 1;
  }
  return { points: total, hours: grid.map((row) => row.map((c) => (c.c ? Math.round((c.s / c.c) * 10) / 10 : null))), peak: total.reduce((m, p) => Math.max(m, p.n), 0) };
}

// ------------------------------------------------------------------ cafe stats (from the CafeStats game script)

let statsCache = { at: 0, value: null };
async function cafeStats(ctx, days = 14, now = Date.now()) {
  if (!ctx.cloud || !ctx.cloud.configured) return { days: [], on: false };
  if (statsCache.value && now - statsCache.at < 5 * 60_000 && statsCache.value.days.length >= days) return statsCache.value;
  const wanted = Array.from({ length: days }, (_, i) => utcDay(now - i * DAY));
  let failed = 0; // v52.2: days Roblox didn't answer for (not the same as a day with no orders)
  const read = await Promise.all(wanted.map((d) => ctx.cloud.getDataStoreText(ctx.config.universeId, CAFE_STATS, d).then((v) => [d, v], (err) => { if (require('../outbox').notAnswering(err)) failed += 1; return [d, null]; })));
  const out = [];
  for (const [day, raw] of read) {
    let v = raw;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
    const r = v && typeof v === 'object' ? v : {};
    const stars = Array.isArray(r.stars) ? r.stars.slice(0, 5).map((x) => Number(x) || 0) : [0, 0, 0, 0, 0];
    const rated = stars.reduce((a, b) => a + b, 0);
    out.push({
      day,
      orders: Number(r.orders) || 0,
      hours: Array.isArray(r.hours) ? r.hours.slice(0, 24).map((x) => Number(x) || 0) : Array(24).fill(0),
      staff: r.staff && typeof r.staff === 'object' ? Object.fromEntries(Object.entries(r.staff).slice(0, 200).map(([k, n]) => [String(k).slice(0, 20), Number(n) || 0])) : {},
      stars,
      rated,
      average: rated ? Math.round((stars.reduce((s, n, i) => s + n * (i + 1), 0) / rated) * 10) / 10 : null,
    });
  }
  const value = { on: out.some((d) => d.orders > 0 || d.rated > 0), days: out, failed };
  if (!failed) statsCache = { at: now, value };
  return value;
}

function cafeSummary(stats) {
  const days = stats.days;
  const hours = Array(24).fill(0);
  const staff = {};
  const stars = [0, 0, 0, 0, 0];
  for (const d of days) {
    d.hours.forEach((n, i) => { hours[i] += n; });
    for (const [k, n] of Object.entries(d.staff)) staff[k] = (staff[k] || 0) + n;
    d.stars.forEach((n, i) => { stars[i] += n; });
  }
  const rated = stars.reduce((a, b) => a + b, 0);
  return {
    orders: days.reduce((n, d) => n + d.orders, 0),
    hours,
    busiestHour: hours.some(Boolean) ? hours.indexOf(Math.max(...hours)) : null,
    topStaff: Object.entries(staff).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, orders]) => ({ name, orders })),
    stars,
    rated,
    average: rated ? Math.round((stars.reduce((s, n, i) => s + n * (i + 1), 0) / rated) * 10) / 10 : null,
  };
}

// ------------------------------------------------------------------ goals

const METRICS = {
  orders: 'Orders',
  ratings: 'Ratings given',
  members: 'Group members',
  players: 'Most players at once',
};

function periodStart(period, now = Date.now()) {
  const d = new Date(new Date(now).toLocaleString('en-US', { timeZone: 'Europe/London' }));
  if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  else d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return now - (new Date(new Date(now).toLocaleString('en-US', { timeZone: 'Europe/London' })) - d);
}

async function goalProgress(ctx, goal, now = Date.now()) {
  const from = periodStart(goal.period, now);
  const days = Math.min(31, Math.ceil((now - from) / DAY) + 1);
  if (goal.metric === 'orders' || goal.metric === 'ratings') {
    const st = await cafeStats(ctx, days, now).catch(() => ({ days: [] }));
    const inRange = st.days.filter((d) => Date.parse(d.day) >= from - DAY);
    return inRange.reduce((n, d) => n + (goal.metric === 'orders' ? d.orders : d.rated), 0);
  }
  if (goal.metric === 'players') return bs(ctx).d.counts.filter((c) => c.t >= from).reduce((m, c) => Math.max(m, Object.values(c.u).reduce((a, b) => a + b, 0)), 0);
  if (goal.metric === 'members') {
    const g = await ctx.roblox.getGroupInfo().catch(() => null);
    return g ? Number(g.memberCount) || 0 : 0;
  }
  return 0;
}

async function goalsWithProgress(ctx, now = Date.now()) {
  const out = [];
  for (const g of bs(ctx).d.goals) {
    const value = await goalProgress(ctx, g, now).catch(() => 0);
    out.push({ ...g, value, percent: Math.min(100, Math.round((value / g.target) * 100)), label: METRICS[g.metric] || g.metric });
  }
  return out;
}

// ------------------------------------------------------------------ staff tools

/** Staff the Inactive staff check finds (no shifts, orders or Discord messages), for a longer time: candidates to demote. */
async function demotionSuggestions(ctx, { days = 30, now = Date.now() } = {}) {
  const root = ctx.rootCtx || ctx;
  const was = root.addons.settings('inactivecheck');
  // findInactive reads its number of days from the add-on settings: borrow them for this check
  const settings = { ...was, days };
  const fake = Object.create(root);
  fake.addons = Object.create(root.addons);
  fake.addons.settings = (name) => (name === 'inactivecheck' ? settings : root.addons.settings(name));
  fake.rootCtx = fake;
  const r = await require('../plus/staff').findInactive(fake, now);
  return r.people.slice(0, 50).map((p) => ({ id: p.id, name: p.name, rank: p.rank, roleName: p.roleName, lastChat: p.lastChat }));
}

// ------------------------------------------------------------------ moderation tools

const BAD_ACTIONS = /warn|kick|ban|strike|blacklist/i;
const NOT_BAD = /un(ban|blacklist)|clear|undone|undo\b|ended|expired|lifted|removed|appeal|denied/i; // v52.2: something being taken away isn't another offence

/** Players with 3 or more warnings, kicks, bans or strikes in 30 days. */
function repeatOffenders(ctx, { min = 3, days = 30, now = Date.now() } = {}) {
  const out = [];
  for (const [userId, list] of Object.entries((ctx.history && ctx.history.data) || {})) {
    const recent = (list || []).filter((e) => e && now - (e.at || 0) < days * DAY && BAD_ACTIONS.test(String(e.action || '')) && !NOT_BAD.test(String(e.action || '')));
    if (recent.length >= min) out.push({ id: Number(userId), name: recent[recent.length - 1].name || userId, count: recent.length, last: recent[recent.length - 1].at, actions: recent.slice(-5).map((e) => e.action) });
  }
  return out.sort((a, b) => b.count - a.count || b.last - a.last).slice(0, 50);
}

/** Temporary bans (group and game) ending in the next day. */
async function bansEndingSoon(ctx, { within = DAY, now = Date.now() } = {}) {
  const out = [];
  const tb = ctx.tempBans && ctx.tempBans.data ? ctx.tempBans.data : {};
  for (const [id, e] of Object.entries(tb)) if (e && e.until > now && e.until - now <= within) out.push({ kind: 'group', id: Number(id), name: e.name || id, until: e.until });
  if (ctx.cloud && ctx.cloud.configured) {
    const r = await ctx.cloud.listActiveBans({ maxPages: 2 }).catch(() => ({ bans: [] }));
    for (const b of r.bans || []) {
      const until = b.expiresAt || null;
      if (until && until > now && until - now <= within) out.push({ kind: 'game', id: Number(b.userId), name: b.name || String(b.userId), until });
    }
  }
  return out.sort((a, b) => a.until - b.until);
}

function evidenceList(ctx, userId) {
  return (bs(ctx).d.evidence[String(userId)] || []).slice().reverse();
}

function saveEvidence(ctx, userId, name, buf, { note = '', by = '', type = '' } = {}) {
  if (!/^\d{1,15}$/.test(String(userId))) throw new UserError('Pick a player first.');
  if (!buf || !buf.length) throw new UserError('Pick a picture.');
  if (buf.length > 8 * 1024 * 1024) throw new UserError('That picture is over 8 MB.');
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
  const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  const isGif = buf.slice(0, 3).toString() === 'GIF';
  if (!isPng && !isJpg && !isWebp && !isGif) throw new UserError('Pictures only (PNG, JPG, WebP or GIF).');
  const ext = isPng ? 'png' : isJpg ? 'jpg' : isWebp ? 'webp' : 'gif';
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const id = newId();
  const file = `${userId}-${id}.${ext}`;
  fs.writeFileSync(path.join(EVIDENCE_DIR, file), buf);
  const store = bs(ctx);
  const list = store.d.evidence[String(userId)] || [];
  list.push({ id, file, note: str(note, 300), by, at: Date.now(), name: str(name, 20), type: type || ext });
  for (const old of list.slice(0, -50)) if (old && old.file) fs.rmSync(path.join(EVIDENCE_DIR, old.file), { force: true }); // v52: don't leave their files behind
  store.d.evidence[String(userId)] = list.slice(-50);
  store.save();
  return id;
}

function evidenceFile(ctx, file) {
  if (!/^\d{1,15}-[a-f0-9]{10}\.(png|jpg|webp|gif)$/.test(String(file))) return null;
  const p = path.join(EVIDENCE_DIR, file);
  if (!fs.existsSync(p)) return null;
  const ext = file.split('.').pop();
  return { file: p, type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` };
}

function removeEvidence(ctx, userId, id) {
  const store = bs(ctx);
  const list = Array.isArray(store.d.evidence[String(userId)]) ? store.d.evidence[String(userId)] : [];
  const item = list.find((e) => e.id === id);
  if (!item) throw new UserError('That picture is already gone.');
  fs.rmSync(path.join(EVIDENCE_DIR, item.file), { force: true });
  store.d.evidence[String(userId)] = list.filter((e) => e.id !== id);
  store.save();
}

/** Discord's own AutoMod: one rule kept in step with the word list. */
async function syncWordFilter(ctx, client, { words, alertChannelId = '', timeoutSeconds = 0 }) {
  const guild = client && client.guilds ? client.guilds.cache.get(String(ctx.config.serverId)) : null;
  if (!guild) throw new UserError("The bot can't see your Discord server right now.");
  const list = [...new Set(String(words || '').split(/[\n,]+/).map((w) => w.trim().toLowerCase()).filter(Boolean))];
  if (list.length > 1000) throw new UserError('Discord allows up to 1,000 words.');
  if (list.some((w) => w.length > 60)) throw new UserError('Each word or phrase can be up to 60 characters.');
  const store = bs(ctx);
  const actions = [{ type: 1, metadata: { customMessage: 'That message has a word this server doesn\'t allow.' } }];
  if (alertChannelId) actions.push({ type: 2, metadata: { channel: alertChannelId } });
  if (timeoutSeconds > 0) actions.push({ type: 3, metadata: { durationSeconds: Math.min(2_419_200, timeoutSeconds) } });
  const rules = guild.autoModerationRules;
  let rule = null;
  if (store.d.wordfilter.ruleId) {
    try {
      rule = await rules.fetch(store.d.wordfilter.ruleId);
    } catch (err) {
      // v52.2: only "that rule doesn't exist" means it's gone. Anything else used to make a second rule, or leave the old one on.
      if (err.code !== 10066) throw new UserError(`The word filter wasn't changed: ${plainDiscordError(err) || "Discord isn't answering. Try again in a minute."}`);
    }
  }
  if (!list.length) {
    if (rule) {
      try {
        await rule.delete('Word filter emptied on the staff panel');
      } catch (err) {
        if (err.code !== 10066) throw new UserError(`The word filter is still on: ${plainDiscordError(err) || "Discord isn't answering. Try again in a minute."}`);
      }
    }
    store.d.wordfilter = { words: [], ruleId: null };
    store.save();
    return 'Word filter switched off (the list is empty).';
  }
  const data = { name: 'Word filter (bot)', eventType: 1, triggerType: 1, triggerMetadata: { keywordFilter: list.map((w) => (w.includes(' ') ? w : `*${w}*`)) }, actions, enabled: true };
  try {
    if (rule) rule = await rule.edit(data);
    else rule = await rules.create({ ...data, reason: 'Word filter set up on the staff panel' });
  } catch (err) {
    if (/Missing Permissions|50013/.test(err.message)) throw new UserError('The bot needs the Manage Server permission to change the word filter.');
    throw new UserError(`Discord didn't accept the word filter: ${err.message}`);
  }
  store.d.wordfilter = { words: list, ruleId: rule.id, alertChannelId, timeoutSeconds };
  store.save();
  return `Word filter saved: ${list.length} word${list.length === 1 ? '' : 's'} blocked.`;
}

// ------------------------------------------------------------------ embed builder

function buildEmbed(body) {
  const title = str(body.title, 256);
  const description = str(body.description, 4000);
  if (!title && !description) throw new UserError('Write a title or some text.');
  const color = /^#?[0-9a-f]{6}$/i.test(str(body.color, 7)) ? parseInt(str(body.color, 7).replace('#', ''), 16) : 0x5865f2;
  const url = (u) => (/^https:\/\/\S+$/i.test(str(u, 500)) ? str(u, 500) : undefined);
  const fields = (Array.isArray(body.fields) ? body.fields : []).slice(0, 10).map((f) => ({ name: str(f && f.name, 256), value: str(f && f.value, 1024), inline: Boolean(f && f.inline) })).filter((f) => f.name && f.value);
  const e = { color };
  if (title) e.title = title;
  if (description) e.description = description;
  if (url(body.image)) e.image = { url: url(body.image) };
  if (url(body.thumbnail)) e.thumbnail = { url: url(body.thumbnail) };
  if (str(body.footer, 2048)) e.footer = { text: str(body.footer, 2048) };
  if (fields.length) e.fields = fields;
  if (body.timestamp) e.timestamp = new Date().toISOString();
  return e;
}

// ------------------------------------------------------------------ daily report

async function dailyReport(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('dailyreport')) return null;
  const s = ctx.addons.settings('dailyreport');
  const [h, m] = String(s.time || '09:00').split(':').map(Number);
  const uk = new Date(new Date(now).toLocaleString('en-US', { timeZone: 'Europe/London' }));
  if (uk.getHours() * 60 + uk.getMinutes() < h * 60 + m) return null;
  const store = bs(ctx);
  const today = ukDay(now);
  if (store.d.report.lastDay === today) return null;
  const yesterday = utcDay(now - DAY);
  const st = await cafeStats(ctx, 2, now).catch(() => ({ days: [], failed: 1 }));
  // v52.2: Roblox isn't answering: wait for it (up to 3 hours) instead of reporting 0 orders
  if (st.failed && uk.getHours() * 60 + uk.getMinutes() < h * 60 + m + 180) return null;
  store.d.report.lastDay = today;
  store.save();
  const day = st.days.find((d) => d.day === yesterday) || { orders: 0, hours: [], staff: {}, rated: 0, average: null };
  const sum = cafeSummary({ days: [day] });
  const counts = store.d.counts.filter((c) => utcDay(c.t) === yesterday);
  const peak = counts.reduce((mx, c) => Math.max(mx, Object.values(c.u).reduce((a, b) => a + b, 0)), 0);
  const mistakes = store.d.mistakes.filter((x) => utcDay(x.at) === yesterday).length;
  const lines = [
    `☕ **Orders:** ${st.failed ? "couldn't be read (Roblox wasn't answering)" : sum.orders}`,
    `👥 **Most players at once:** ${peak}`,
    sum.busiestHour !== null ? `⏰ **Busiest hour:** ${String(sum.busiestHour).padStart(2, '0')}:00 (UTC)` : null,
    sum.average !== null ? `⭐ **Average rating:** ${sum.average} from ${sum.rated} rating${sum.rated === 1 ? '' : 's'}` : null,
    sum.topStaff.length ? `🏆 **Top staff:** ${sum.topStaff.slice(0, 3).map((t) => `${t.name} (${t.orders})`).join(', ')}` : null,
    mistakes ? `📝 **Order mistakes logged:** ${mistakes}` : null,
  ].filter(Boolean);
  const goals = await goalsWithProgress(ctx, now).catch(() => []);
  for (const g of goals.slice(0, 5)) lines.push(`🎯 **${g.name}:** ${g.value} / ${g.target} (${g.percent}%)`);
  if (s.channelId) await require('../outbox').send(client, 'post', s.channelId, { embeds: [{ color: 0xe8a33d, title: `Daily cafe report: ${new Date(now - DAY).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`, description: lines.join('\n') }] }, { keepMinutes: 720 });
  return lines;
}

// ------------------------------------------------------------------ timed alerts (ban reminders, repeat offenders)

async function postAlert(ctx, client, channelId, embed) {
  const id = channelId || ctx.config.logChannelId;
  if (!id || !client) return;
  await require('../outbox').send(client, 'post', id, { embeds: [embed] }, { keepMinutes: 720 });
}

async function modAlerts(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('modalerts')) return [];
  const s = ctx.addons.settings('modalerts');
  const store = bs(ctx);
  const sent = [];
  if (s.banReminders !== false) {
    for (const b of await bansEndingSoon(ctx, { now })) {
      const key = `ban:${b.kind}:${b.id}:${b.until}`;
      if (store.d.reminded[key]) continue;
      store.d.reminded[key] = now;
      sent.push(key);
      await postAlert(ctx, client, s.channelId, { color: 0xf39c12, title: '⏳ Ban ending soon', description: `**${b.name}** (${b.id}): ${b.kind === 'game' ? 'game' : 'group'} ban ends <t:${Math.floor(b.until / 1000)}:R>. Check whether it should be longer.` });
    }
  }
  if (s.repeatOffenders !== false) {
    for (const o of repeatOffenders(ctx, { min: Number(s.min) || 3, now })) {
      const last = store.d.offenders[o.id] || 0;
      if (now - last < 7 * DAY) continue;
      store.d.offenders[o.id] = now;
      sent.push(`off:${o.id}`);
      await postAlert(ctx, client, s.channelId, { color: 0xe74c3c, title: '🔁 Repeat offender', description: `**${o.name}** (${o.id}) has ${o.count} warnings, kicks, bans or strikes in the last 30 days: ${o.actions.join(', ')}.` });
    }
  }
  for (const [k, t] of Object.entries(store.d.reminded)) if (now - t > 60 * DAY) delete store.d.reminded[k];
  store.save();
  return sent;
}

module.exports = {
  GAME_CONFIG, LEADERBOARD, CAFE_STATS, SCRIPT_VERSIONS, METRICS,
  cleanQuiz, saveQuiz, cleanRankShop, saveRankShop, cleanMenu, saveMenu,
  adjustPoints, readLeaderboard, newSeason, scriptReport, samplePlayers, playerChart,
  cafeStats, cafeSummary, goalsWithProgress, goalProgress, periodStart, demotionSuggestions,
  repeatOffenders, bansEndingSoon, evidenceList, saveEvidence, evidenceFile, removeEvidence,
  syncWordFilter, buildEmbed, dailyReport, modAlerts, utcDay, ukDay,
  resetStatsCache: () => { statsCache = { at: 0, value: null }; },
};
