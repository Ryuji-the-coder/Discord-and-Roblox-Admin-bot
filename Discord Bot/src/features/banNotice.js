'use strict';

/**
 * v51: tells someone on Discord when they're banned from the group or the game on the dashboard
 * (a player's page, Bulk bans, Mass action or an approved request). /groupban, /grouptempban and
 * /gameban already told people themselves.
 *
 * Only works for people who linked their Roblox account with /verify: Roblox doesn't let bots
 * message players. The message never mentions the dashboard, and the reason typed for a game ban
 * stays staff-only (as with /gameban).
 *
 * The bot can't message someone once Ban sync has banned them from Discord, so the Discord ban
 * waits (a few seconds at most) until their message has gone: see hold(), release() and wait().
 */

const { escapeMarkdown } = require('discord.js');
const { sendDm } = require('../notify');
const { COLORS, NO_REASON, safeText } = require('../util');

const HOLD_MS = 20_000; // a hold always ends by itself
const holds = new Map(); // Roblox user ID -> { promise, done, timer }

/** Call before banning someone who's about to get a message. */
function hold(userId) {
  release(userId);
  let done;
  const promise = new Promise((r) => { done = r; });
  const timer = setTimeout(() => release(userId), HOLD_MS);
  if (timer.unref) timer.unref();
  holds.set(String(userId), { promise, done, timer });
}

/** Call when the message has gone (or there isn't one). */
function release(userId) {
  const h = holds.get(String(userId));
  if (!h) return;
  holds.delete(String(userId));
  clearTimeout(h.timer);
  h.done();
}

/** Ban sync waits here before banning them from Discord. */
async function wait(userId) {
  const h = holds.get(String(userId));
  if (h) await h.promise;
}

const settingsOf = (ctx) => {
  const root = ctx.rootCtx || ctx;
  if (!root.addons || !root.addons.enabled('banmessages')) return null;
  return root.addons.settings('banmessages');
};

const lifts = (until) => `The ban lifts <t:${Math.floor(until / 1000)}:f>.`;

/**
 * What the message says. ban: { user, by, reason, message, group, game }, where group and game are
 * { until } (null = permanent) or missing.
 */
function build(ban, s) {
  const { user, group, game } = ban;
  const where = [group && 'the Roblox group', game && 'the game'].filter(Boolean).join(' and ');
  const ends = [group, game].filter(Boolean).map((x) => x.until || null);
  const allTemp = ends.every(Boolean);
  const same = ends.every((x) => Math.abs((x || 0) - (ends[0] || 0)) < 120_000);
  const account = `your Roblox account **@${safeText(user.name)}**`;
  const who = s.showWho && ban.by ? `**${escapeMarkdown(String(ban.by).split(', approved by')[0])}** banned ${account}` : `Y${account.slice(1)} has been banned`;
  let when = '';
  if (same) when = allTemp ? ` ${lifts(ends[0])}` : ' This ban is permanent.';
  else when = [group && `Group: ${group.until ? lifts(group.until) : 'permanent.'}`, game && `Game: ${game.until ? lifts(game.until) : 'permanent.'}`].filter(Boolean).map((x) => `\n${x}`).join('');
  const reason = group && s.showReason && ban.reason && ban.reason !== NO_REASON ? ban.reason : '';
  return {
    title: `You have been ${allTemp ? 'temporarily ' : ''}banned from ${where}`,
    description: `${who} from ${where}.${when}${s.extra ? `\n\n${s.extra}` : ''}`,
    fields: [{ name: 'Reason', value: reason }, { name: 'Message', value: ban.message && ban.message !== reason ? ban.message : '' }],
    color: COLORS.danger,
  };
}

/**
 * Sends it. Returns what to add to the result shown to staff ('' when these messages are off).
 * Never throws, so a ban never fails because of its message.
 */
async function tell(ctx, client, ban) {
  try {
    const s = settingsOf(ctx);
    const info = { ...ban, group: s && s.group ? ban.group : null, game: s && s.game ? ban.game : null };
    if (!s || (!info.group && !info.game)) return '';
    const root = ctx.rootCtx || ctx;
    const discordId = root.links ? root.links.findByRoblox(ban.user.id) : null;
    if (!discordId) return ' No Discord message: they haven\'t used /verify.';
    const target = client && client.users ? await client.users.fetch(discordId).catch(() => null) : null;
    return (await sendDm(target, build(info, s))) ? ' They were told by Discord DM.' : " Couldn't message them on Discord (their DMs are closed, or they've left the server).";
  } catch (err) {
    console.warn(`[ban messages] Couldn't tell ${ban.user && ban.user.name}: ${err.message}`);
    return " Couldn't message them on Discord.";
  } finally {
    release(ban.user.id);
  }
}

module.exports = { hold, release, wait, build, tell };
