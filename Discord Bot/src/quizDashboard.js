'use strict';

/**
 * The dashboard's Quiz Centre page.
 *
 * Uses the same blacklist and "waiting for promotion" list as the /quiz... commands
 * (quizcentre.js), and reads each player's quiz record from the Quiz Centre's own
 * data store (QuizCentre_v2, key u_<userId>), which the game writes:
 *   { attempts, lastScore, lastAttemptAt, passed, passedAt, promoted, cooldownUntil, lang }
 * Times in that record are in seconds (Roblox os.time()).
 */

const { UserError } = require('./errors');
const { blacklistStore, readPending, currentRank } = require('./quizcentre');

const RECORD_STORE = 'QuizCentre_v2'; // must match Config.DataStoreName in the Quiz Centre
const LANGUAGES = { en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', tr: 'Turkish', ru: 'Russian', ko: 'Korean', ja: 'Japanese', zh: 'Chinese' };

let found = { at: 0, id: null, name: null };

/**
 * The Quiz Centre's Universe ID: QUIZ_UNIVERSE_ID, or the game in
 * ROBLOX_GAME_UNIVERSE_IDS with "quiz" in its name. Null if there isn't one.
 */
async function quizUniverse(ctx) {
  if (ctx.config.quizUniverseId) return String(ctx.config.quizUniverseId);
  if (found.at && Date.now() - found.at < 10 * 60_000) return found.id;
  let id = null;
  let name = null;
  for (const u of (ctx.config.gameUniverseIds || []).map(String)) {
    const g = await Promise.resolve().then(() => ctx.roblox.getGame(u)).catch(() => null);
    if (g && /quiz/i.test(String(g.name || ''))) {
      id = u;
      name = g.name;
      break;
    }
  }
  found = { at: Date.now(), id, name };
  return id;
}

function resetQuizCache() {
  found = { at: 0, id: null, name: null };
}

const isMissing = (err) => /not.?found|404/i.test(String(err && err.message));

/** A player's quiz record from the game, or null if they've never taken it. */
async function readRecord(ctx, universeId, userId) {
  let value;
  try {
    value = await ctx.cloud.getDataStoreText(universeId, RECORD_STORE, `u_${userId}`);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

/** The record in plain words for the page. */
function describeRecord(record, now = Date.now()) {
  if (!record || !(Number(record.attempts) > 0)) return { taken: false, summary: 'Not taken yet' };
  const sec = (v) => (Number(v) > 0 ? Number(v) * 1000 : null);
  const cooldownUntil = sec(record.cooldownUntil);
  const waiting = !record.passed && cooldownUntil && cooldownUntil > now ? cooldownUntil : null;
  const lastScore = Number.isFinite(Number(record.lastScore)) ? Number(record.lastScore) : null;
  let summary;
  if (record.passed) summary = `Passed${record.promoted === false ? ', but not promoted yet' : ''}`;
  else if (waiting) summary = `Failed the last try · can retake after ${new Date(waiting).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  else summary = 'Failed the last try · can retake now';
  return {
    taken: true,
    summary,
    passed: Boolean(record.passed),
    promoted: record.promoted === undefined ? null : Boolean(record.promoted),
    attempts: Number(record.attempts) || 0,
    lastScore,
    lastAttemptAt: sec(record.lastAttemptAt),
    passedAt: sec(record.passedAt),
    cooldownUntil: waiting,
    language: record.lang ? LANGUAGES[record.lang] || String(record.lang) : null,
  };
}

/** One player's quiz details for the lookup card. */
async function quizFor(ctx, userId) {
  const universeId = await quizUniverse(ctx);
  const blacklisted = blacklistStore(ctx).get(userId);
  if (!universeId || !(ctx.cloud && ctx.cloud.configured)) return { available: false, blacklisted: blacklisted ? { reason: blacklisted.reason || '', by: blacklisted.by || '', at: blacklisted.at || null } : null };
  const record = await readRecord(ctx, universeId, userId);
  return {
    available: true,
    universeId,
    ...describeRecord(record),
    blacklisted: blacklisted ? { reason: blacklisted.reason || '', by: blacklisted.by || '', at: blacklisted.at || null } : null,
  };
}

/** Lets a player who failed take the quiz again straight away. Returns true if they were waiting. */
async function clearCooldown(ctx, userId) {
  const universeId = await quizUniverse(ctx);
  if (!universeId) throw new UserError("I can't find your Quiz Centre. Add its Universe ID to ROBLOX_GAME_UNIVERSE_IDS (or QUIZ_UNIVERSE_ID) in settings.txt.");
  const record = await readRecord(ctx, universeId, userId);
  if (!record || !(Number(record.attempts) > 0)) throw new UserError("They haven't taken the quiz yet, so there's nothing to reset.");
  if (record.passed) throw new UserError('They already passed the quiz.');
  const waiting = Number(record.cooldownUntil) * 1000 > Date.now();
  if (!waiting) throw new UserError('They can already retake the quiz. There is no wait to clear.');
  const updated = { ...record };
  delete updated.cooldownUntil;
  await ctx.cloud.setDataStoreValue(universeId, RECORD_STORE, `u_${userId}`, updated);
  return true;
}

/** Everything the Quiz Centre page shows. */
async function quizPage(ctx, { checkRanks = true } = {}) {
  const gameOn = Boolean(ctx.cloud && ctx.cloud.configured);
  const universeId = await quizUniverse(ctx);
  const game = universeId ? await Promise.resolve().then(() => ctx.roblox.getGame(universeId)).catch(() => null) : null;
  const blacklist = blacklistStore(ctx).list().map((e) => ({ id: e.userId, name: e.name, reason: e.reason || '', by: e.by || '', at: e.at || null }));
  let pending = [];
  let problems = [];
  if (gameOn && (ctx.config.gameUniverseIds || []).length) {
    const r = await readPending(ctx).catch((err) => ({ people: [], problems: [{ universeId: '-', error: err.message }] }));
    problems = r.problems;
    const people = r.people.slice(0, 25);
    pending = await Promise.all(people.map(async (p) => {
      const rank = checkRanks ? await currentRank(ctx.config.groupId, p.userId) : null;
      const target = Number(p.targetRank) || 0;
      return {
        id: p.userId,
        name: String(p.name || p.userId),
        universeId: p.universeId,
        score: p.score === undefined ? null : Number(p.score),
        total: Number(p.total) || 10,
        at: Number(p.at) ? Number(p.at) * 1000 : null,
        targetRank: target || null,
        rank,
        done: rank !== null && target > 0 && rank >= target,
      };
    }));
  }
  const inList = universeId ? (ctx.config.gameUniverseIds || []).map(String).includes(universeId) : false;
  let note = '';
  if (!gameOn) note = 'Game features are off. Add ROBLOX_API_KEY to settings.txt to use the Quiz Centre page.';
  else if (!universeId) note = "I can't find your Quiz Centre. Add its Universe ID to ROBLOX_GAME_UNIVERSE_IDS in settings.txt (or set QUIZ_UNIVERSE_ID), then restart the bot.";
  else if (!inList) note = 'Your Quiz Centre is not in ROBLOX_GAME_UNIVERSE_IDS, so the blacklist is not copied into it. Add it there and restart the bot.';
  return {
    gameOn,
    universeId,
    game: game ? { name: game.name, playing: game.playing, visits: game.visits, url: game.rootPlaceId ? `https://www.roblox.com/games/${game.rootPlaceId}` : null } : null,
    blacklist,
    pending,
    problems: problems.map((p) => `Game ${p.universeId}: ${p.error}`),
    note,
  };
}

module.exports = { RECORD_STORE, quizUniverse, resetQuizCache, readRecord, describeRecord, quizFor, clearCooldown, quizPage };
