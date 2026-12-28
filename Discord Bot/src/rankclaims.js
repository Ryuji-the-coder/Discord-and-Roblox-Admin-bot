'use strict';

/**
 * Rank claims from the in-game Rank Shop (PointsAndRanks script).
 *
 * The game saves each claim in its "RankClaims_v1" data store as
 *   { v, userId, name, rank, cost, status: "pending", at }
 * Every 30 seconds the bot reads pending claims in each game, promotes the
 * player with the bot account, then writes status "done" or "failed" back.
 * The game then tells the player (and refunds points if it failed).
 */

const { RobloxError } = require('./roblox');
const { COLORS, buildLogEmbed, postLog, robloxName } = require('./util');
const { sendDm } = require('./notify');

const DATA_STORE = 'RankClaims_v1'; // must match the PointsAndRanks script
const POINTS_STORE = 'CafePoints_v1'; // must match the PointsAndRanks script
const BY = 'Points rank shop';

/**
 * v52.1: claims the bot has started promoting: "game:player:rank:when" -> time. If the promotion went
 * through but Roblox dropped out before "done" was saved, the next round finishes the claim instead of
 * seeing "they already have that rank" and giving the points back. Kept in data/addon-state.json too.
 */
const started = new Map();
const claimKey = (universeId, id, claim) => `${universeId}:${id}:${claim.rank}:${claim.at || ''}`;
function saveStarted(ctx) {
  for (const [k, at] of started) if (Date.now() - at > 7 * 86_400_000) started.delete(k);
  try { if (ctx.addonState) ctx.addonState.set('rankClaims', Object.fromEntries(started)); } catch { /* the copy in memory still works */ }
}
function wasStarted(ctx, key) {
  if (started.has(key)) return true;
  const saved = ctx.addonState ? ctx.addonState.get('rankClaims', null) : null;
  return Boolean(saved && Object.prototype.hasOwnProperty.call(saved, key));
}
function forget(ctx, key) {
  if (started.delete(key)) saveStarted(ctx);
}

function parseValue(value) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' ? value : null;
}

/** Problems that won't fix themselves: the claim fails and the game refunds the points. */
function checkClaim(ctx, { role, bot, targetRole, rank }) {
  const guarded = ctx.config.protectedRanks || [];
  if (!targetRole) return "That rank doesn't exist in the group any more. Ask a manager.";
  if (!role) return 'You need to be in the group to claim a rank. Join the group, then try again.';
  if (role.rank >= rank) return `You already have ${targetRole.name} or higher.`;
  if (role.rank >= bot.rank || guarded.includes(role.rank)) return "Your current rank can't be changed automatically. Ask a manager.";
  if (rank >= bot.rank || guarded.includes(rank)) return `${targetRole.name} can't be given automatically. Ask a manager.`;
  return null;
}

async function finishClaim(ctx, universeId, id, claim, status, extra) {
  const value = JSON.stringify({ ...claim, ...extra, status, processedAt: Math.floor(Date.now() / 1000) });
  await ctx.cloud.setDataStoreText(universeId, DATA_STORE, id, value);
  // Tell running servers straight away (they also check every 30 seconds).
  await ctx.cloud.publish({ action: 'rankclaim', userId: Number(claim.userId) }, universeId).catch(() => {});
}

/** Handles one pending claim. Returns 'done', 'failed' or 'retry'. */
async function handleClaim(ctx, client, universeId, id, claim) {
  const userId = Number(claim.userId);
  const rank = Number(claim.rank);
  if (!Number.isSafeInteger(userId) || String(userId) !== String(id) || !Number.isInteger(rank) || rank < 1 || rank > 255) {
    await finishClaim(ctx, universeId, id, claim, 'failed', { reason: 'This claim was not valid. Please try again.' });
    return 'failed';
  }

  let roles;
  let role;
  let bot;
  try {
    [roles, role, bot] = await Promise.all([ctx.roblox.getRoles({ fresh: true }), ctx.roblox.getMembership(userId), ctx.roblox.getBotStanding({ fresh: true })]);
  } catch (err) {
    console.warn(`[rank claims] Couldn't check @${claim.name}'s claim yet: ${err.message}`);
    return 'retry';
  }
  const targetRole = roles.find((r) => r.rank === rank) || null;
  const user = { id: userId, name: String(claim.name || userId), displayName: String(claim.name || userId) };

  const key = claimKey(universeId, id, claim);
  const alreadyGiven = Boolean(role && targetRole && role.rank === rank && wasStarted(ctx, key)); // last round got this far
  const problem = alreadyGiven ? null : checkClaim(ctx, { role, bot, targetRole, rank });
  if (problem) {
    forget(ctx, key);
    await finishClaim(ctx, universeId, id, claim, 'failed', { reason: problem });
    await postLog(client, ctx.config, buildLogEmbed({
      action: 'Roblox group: rank claim refused',
      target: `${robloxName(user)}\nID ${userId}`,
      by: BY,
      details: `Wanted rank ${rank} for ${claim.cost} points. ${problem}`,
      color: COLORS.warn,
    }));
    return 'failed';
  }

  if (!alreadyGiven) try {
    started.set(key, Date.now());
    saveStarted(ctx);
    await ctx.roblox.setRole(userId, targetRole.id);
  } catch (err) {
    // 401/429/5xx/network: try again next round. Anything else (e.g. a permission refusal): fail and refund.
    if (err instanceof RobloxError && (err.status === 0 || err.status === 401 || err.status === 429 || err.status >= 500)) {
      console.warn(`[rank claims] Couldn't promote @${claim.name} yet: ${err.message}`);
      return 'retry';
    }
    forget(ctx, key);
    await finishClaim(ctx, universeId, id, claim, 'failed', { reason: 'The promotion was refused by Roblox. Ask a manager.' });
    console.warn(`[rank claims] Promotion of @${claim.name} refused: ${err.message}`);
    return 'failed';
  }

  await finishClaim(ctx, universeId, id, claim, 'done', { roleName: targetRole.name });
  forget(ctx, key);
  const change = alreadyGiven ? `Now ${targetRole.name} (${targetRole.rank})` : `${role.name} (${role.rank}) → ${targetRole.name} (${targetRole.rank})`;
  ctx.history.add(userId, { action: 'Rank claimed with points', details: `${change} · ${claim.cost} points`, name: user.name, moderatorId: 'rankshop', moderatorTag: BY });
  await postLog(client, ctx.config, buildLogEmbed({ action: 'Roblox group: rank claimed with points', target: `${robloxName(user)}\nID ${userId}`, by: BY, details: `${change}\nCost: ${claim.cost} points`, color: COLORS.ok }));

  // DM them on Discord if they linked their account with /verify.
  const discordId = ctx.links && ctx.links.findByRoblox(userId);
  if (discordId && client.users) {
    const member = await client.users.fetch(discordId).catch(() => null);
    if (member) {
      await sendDm(member, {
        title: 'Rank claimed!',
        description: `Your Roblox account **@${user.name}** is now **${targetRole.name}** in the group.`,
        fields: [{ name: 'Points spent', value: String(claim.cost) }],
        color: COLORS.ok,
      });
    }
  }
  return 'done';
}

/** One pass over every game. Returns counts, e.g. { done: 1, failed: 0, retry: 0 }. */
async function processRankClaims(ctx, client) {
  const counts = { done: 0, failed: 0, retry: 0 };
  if (!ctx.cloud || !ctx.cloud.configured) return counts;
  for (const universeId of ctx.config.gameUniverseIds || []) {
    let ids;
    try {
      ids = await ctx.cloud.listDataStoreEntryIds(universeId, DATA_STORE);
    } catch (err) {
      if (err.status !== 404) console.warn(`[rank claims] Couldn't read claims for game ${universeId}: ${err.message}`);
      continue;
    }
    for (const id of ids) {
      let claim;
      try {
        claim = parseValue(await ctx.cloud.getDataStoreText(universeId, DATA_STORE, id));
      } catch (err) {
        console.warn(`[rank claims] Couldn't read claim ${id}: ${err.message}`);
        continue;
      }
      if (!claim || claim.status !== 'pending') continue;
      try {
        counts[await handleClaim(ctx, client, universeId, id, claim)] += 1;
      } catch (err) {
        console.warn(`[rank claims] Problem with claim ${id}: ${err.message}`);
        counts.retry += 1;
      }
    }
  }
  return counts;
}

/** A player's saved points in one game, or null if they have none yet. */
async function getPoints(ctx, universeId, userId) {
  try {
    const value = await ctx.cloud.getDataStoreText(universeId, POINTS_STORE, String(userId));
    const n = Number(typeof value === 'string' ? value : value);
    return Number.isFinite(n) ? n : null;
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

module.exports = { processRankClaims, handleClaim, checkClaim, getPoints, DATA_STORE, POINTS_STORE };
