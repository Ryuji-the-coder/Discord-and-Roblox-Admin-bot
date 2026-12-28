'use strict';

/**
 * v49 add-on: Game health check. Every 3 hours (and from "Check now") the bot checks each game:
 *  - Roblox can find the game
 *  - the API key can still read its data stores (quiz, ranks, live servers, moderators...)
 *  - the API key can still read its bans (game bans, appeals)
 *  - when people are playing, the game's servers are reporting in (GameModeration is running)
 *  - (with the "In-game panel actions in the Bot log" add-on on) the in-game panel has posted in the last 30 days
 * When something stops working (or works again), it posts in the log channel (Bot log and HR copies too)
 * and DMs the owner. Nothing in the game is changed.
 */

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../util');

const PANEL_QUIET_DAYS = 30;

function universesOf(ctx) {
  return [...new Set([ctx.config.universeId, ...(ctx.config.gameUniverseIds || [])].filter(Boolean).map(String))];
}

/**
 * Runs the checks. Returns { problems: [{ key, text }], games: [{ universeId, name, playing, servers }], unknown: [key] }.
 * v52: unknown = checks Roblox didn't answer (it's down or busy). They're neither a problem nor fixed.
 */
async function runGameChecks(ctx, now = Date.now()) {
  const { isRobloxSide } = require('./health');
  const problems = [];
  const games = [];
  const unknown = [];
  if (!ctx.cloud || !ctx.cloud.configured) return { problems, games, unknown, off: true };
  const live = await require('../liveServers').liveServers(ctx, { fresh: true }).catch(() => ({ games: [] }));
  for (const u of universesOf(ctx)) {
    let failed = null;
    const game = await ctx.roblox.getGame(u).catch((err) => { failed = err; return null; });
    const name = game && game.name ? game.name : `Game ${u}`;
    const info = { universeId: u, name, playing: game ? Number(game.playing) || 0 : null, servers: 0 };
    games.push(info);
    if (!game && isRobloxSide(failed)) {
      info.unknown = true;
      unknown.push(...['game', 'datastores', 'scripts', 'bans'].map((k) => `${u}:${k}`));
      continue;
    }
    if (!game) {
      problems.push({ key: `${u}:game`, text: `**${name}**: Roblox couldn't find this game (universe ${u}). Check the universe ID in settings.txt.` });
      continue;
    }
    const lg = (live.games || []).find((g) => String(g.universeId) === u);
    const noAnswer = !lg || (lg.error && isRobloxSide({ message: lg.error }));
    if (noAnswer) unknown.push(`${u}:datastores`, `${u}:scripts`);
    else if (lg.error) {
      problems.push({ key: `${u}:datastores`, text: `**${name}**: the API key can't read this game's data stores (${lg.error}). Quiz results, rank claims, live servers and in-game moderators won't update. In Creator Hub > Open Cloud > API Keys, check the key still has this game under "universe-datastores" with read and list ticked.` });
    }
    info.servers = lg ? lg.servers.length : 0;
    if (lg && !lg.error && info.playing > 0 && info.servers === 0) {
      problems.push({ key: `${u}:scripts`, text: `**${name}**: ${info.playing} people are playing, but no game server is reporting to the bot. The GameModeration script may be missing, switched off or erroring (check the server output in Studio, or that it's in ServerScriptService).` });
    }
    try {
      await ctx.cloud.request('GET', `/cloud/v2/universes/${u}/user-restrictions?maxPageSize=1`);
    } catch (err) {
      const status = Number(err && err.status) || 0;
      if (isRobloxSide(err) || !status) unknown.push(`${u}:bans`);
      else problems.push({ key: `${u}:bans`, text: `**${name}**: the API key can't read this game's bans (${err.message}). /gameban, /gameunban and appeals won't work for it. In Creator Hub > Open Cloud > API Keys, check the key still has this game under "universe.user-restriction" with read and write ticked.` });
    }
  }
  if (ctx.addons && ctx.addons.enabled('gamepanellog') && ctx.botLog && Array.isArray(ctx.botLog.items)) {
    const last = ctx.botLog.items.filter((x) => /^In-game panel:/i.test(String(x.action || ''))).reduce((m, x) => Math.max(m, Number(x.at) || 0), 0);
    const started = (ctx.addonState.get('gamewatch', {}) || {}).since || now;
    if (now - Math.max(last, started) > PANEL_QUIET_DAYS * 86400_000) {
      problems.push({ key: 'panel', text: `The in-game admin panel hasn't posted anything for over ${PANEL_QUIET_DAYS} days. If moderators have used it, check the AdminPanel script's LOG_WEBHOOK_URL is a webhook for your log channel.` });
    }
  }
  return { problems, games, unknown };
}

/** One line per game, for "Check now". */
function summary(r) {
  if (r.off) return 'Game checks need ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID in settings.txt.';
  const games = r.games.map((g) => `${g.name}: ${g.unknown ? 'not checked' : g.playing === null ? 'not found' : `${g.playing} playing, ${g.servers} server${g.servers === 1 ? '' : 's'} reporting`}`).join(' · ');
  if (!r.problems.length && (r.unknown || []).length) return `Roblox isn't answering right now, so not everything could be checked. Try again in a few minutes. ${games}`;
  return r.problems.length ? `${r.problems.length} problem${r.problems.length === 1 ? '' : 's'}: ${r.problems.map((p) => p.text.replace(/\*\*/g, '')).join(' ')}` : `Everything looks fine. ${games}`;
}

/** Runs the checks and posts about anything that changed since last time. */
async function checkGames(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('gamewatch')) return [];
  const before = ctx.addonState.get('gamewatch', {}) || {};
  const r = await runGameChecks(ctx, now);
  if (r.off) return [];
  const was = new Set(before.problems || []);
  const isNow = new Set(r.problems.map((p) => p.key));
  const fresh = r.problems.filter((p) => !was.has(p.key));
  // Roblox didn't answer: keep what we knew, and say nothing about it until it does
  const notChecked = new Set(r.unknown || []);
  const kept = [...was].filter((k) => !isNow.has(k) && notChecked.has(k));
  const fixed = [...was].filter((k) => !isNow.has(k) && !notChecked.has(k));
  ctx.addonState.set('gamewatch', { since: before.since || now, at: now, problems: [...isNow, ...kept], games: r.games });
  const embeds = [];
  if (fresh.length) embeds.push(new EmbedBuilder().setColor(COLORS.danger).setTitle(`⚠️ Game check: ${fresh.length === 1 ? 'a problem' : `${fresh.length} problems`}`).setDescription(fresh.map((p) => `• ${p.text}`).join('\n\n').slice(0, 4000)).setTimestamp(now));
  if (fixed.length) embeds.push(new EmbedBuilder().setColor(COLORS.ok).setTitle('✅ Game check: working again').setDescription(`${fixed.length} problem${fixed.length === 1 ? ' is' : 's are'} fixed.`).setTimestamp(now));
  for (const e of embeds) {
    if (ctx.config.logChannelId && client) {
      const ch = await client.channels.fetch(ctx.config.logChannelId).catch(() => null);
      if (ch && typeof ch.send === 'function') {
        const sent = await ch.send({ embeds: [e] }).catch(() => null);
        if (sent) await require('../features/botLog').afterPost(ctx.config.logChannelId, { embeds: [e] }).catch(() => {});
      }
    }
    const owner = typeof ctx.ownerDiscordId === 'function' ? ctx.ownerDiscordId() : null;
    const user = owner && client && client.users ? await client.users.fetch(owner).catch(() => null) : null;
    if (user) await user.send({ embeds: [e] }).catch(() => {});
    console.warn(`[game check] ${e.data.title}`);
  }
  return { fresh, fixed, kept };
}

module.exports = { runGameChecks, checkGames, summary, PANEL_QUIET_DAYS };
