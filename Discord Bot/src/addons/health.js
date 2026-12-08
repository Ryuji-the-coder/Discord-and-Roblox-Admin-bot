'use strict';

/**
 * Built-in: health alerts. Checks the Roblox cookie and the Open Cloud API key every
 * 15 minutes. When one stops working (or starts working again), posts in the log
 * channel and DMs the people in the settings.
 */

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../util');

const FIXES = {
  cookie: 'Log in to the bot account in a private browser window, copy a fresh .ROBLOSECURITY cookie into ROBLOX_COOKIE in settings.txt, and restart the bot.',
  apikey: 'Open Creator Hub > Open Cloud > API Keys, check the key is still active and still has all your games, then restart the bot. If it was deleted, make a new one and paste it into ROBLOX_API_KEY.',
};
const NAMES = { cookie: 'Roblox login (cookie)', apikey: 'Roblox API key' };

/** Checks both. Returns { cookie: true|false, apikey: true|false|null } (null = not set up). */
async function runChecks(ctx) {
  const out = { cookie: null, apikey: null, errors: {}, rawErrors: {} };
  try {
    await ctx.roblox.getSelf({ fresh: true });
    out.cookie = true;
  } catch (err) {
    out.cookie = false;
    out.errors.cookie = err.message;
    out.rawErrors.cookie = err;
  }
  if (ctx.cloud && ctx.cloud.configured && ctx.config.universeId) {
    try {
      await ctx.cloud.request('GET', `/cloud/v2/universes/${ctx.config.universeId}/user-restrictions?maxPageSize=1`);
      out.apikey = true;
    } catch (err) {
      out.apikey = false;
      out.errors.apikey = err.message;
      out.rawErrors.apikey = err;
    }
  }
  return out;
}

/** How long Roblox can be down before we post about it. Short blips fix themselves. */
const OUTAGE_ALERT_MS = 30 * 60_000;

/**
 * Is this Roblox's problem (servers down, overloaded, or can't be reached) rather
 * than something wrong with our cookie or key? Those fix themselves.
 */
function isRobloxSide(err) {
  if (!err) return false;
  const status = Number(err.status) || 0;
  if (status >= 500 || status === 429) return true;
  return /^Couldn't reach Roblox|Roblox is having problems/.test(String(err.message || ''));
}

/** Runs the checks and sends alerts for anything that changed. Returns the alerts sent. */
async function checkHealth(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('health')) return [];
  const result = await runChecks(ctx);
  const before = ctx.addonState.get('health', {}) || {};
  const track = { ...(before.track || {}) };
  const shown = { cookie: before.cookie, apikey: before.apikey };
  const alerts = [];
  for (const key of ['cookie', 'apikey']) {
    if (result[key] === null) continue;
    // older saves only had true/false; false meant we'd already alerted
    const t = { ...(track[key] || (before[key] === false ? { alerted: 'broken' } : {})) };
    if (result[key]) {
      if (t.alerted) alerts.push({ key, ok: true, kind: t.alerted, error: '' });
      track[key] = {};
      shown[key] = true;
      continue;
    }
    const err = result.rawErrors[key];
    if (isRobloxSide(err)) {
      if (!t.downSince) t.downSince = now;
      if (!t.alerted && now - t.downSince >= OUTAGE_ALERT_MS) {
        t.alerted = 'outage';
        alerts.push({ key, ok: false, kind: 'outage', error: result.errors[key] || '', since: t.downSince });
        shown[key] = false;
      }
      // a short blip: keep quiet and keep showing the last known state
    } else if (t.alerted !== 'broken') {
      t.alerted = 'broken';
      delete t.downSince;
      alerts.push({ key, ok: false, kind: 'broken', error: result.errors[key] || '' });
      shown[key] = false;
    }
    track[key] = t;
  }
  ctx.addonState.set('health', { cookie: shown.cookie === undefined ? result.cookie : shown.cookie, apikey: shown.apikey === undefined ? result.apikey : shown.apikey, at: now, track });
  const posted = new Set();
  for (const a of alerts) {
    if (a.kind === 'outage') {
      // one Roblox outage usually breaks both checks: post about it once
      const tag = `outage-${a.ok}`;
      if (posted.has(tag)) continue;
      posted.add(tag);
    }
    let title;
    let text;
    let color;
    if (a.ok) {
      title = a.kind === 'outage' ? '✅ Roblox is working again' : `✅ ${NAMES[a.key]} is working again`;
      text = 'Everything that needed it works again.';
      color = COLORS.ok;
    } else if (a.kind === 'outage') {
      const mins = Math.round((now - a.since) / 60_000);
      title = '⏳ Roblox is having problems';
      text = `The bot hasn't been able to use Roblox for about ${mins} minutes. This is on Roblox's side (or this computer's internet), not your ${a.key === 'cookie' ? 'cookie' : 'API key'}, so there's nothing to fix. Things that need Roblox (ranking, game bans, the quiz blacklist) will fail until it's back. You'll get a message when it is.\n\n(${a.error})`;
      color = COLORS.warn;
    } else {
      title = `⚠️ ${NAMES[a.key]} has stopped working`;
      text = `${a.error}\n\n**How to fix it:** ${FIXES[a.key]}`;
      color = COLORS.danger;
    }
    const e = new EmbedBuilder().setColor(color).setTitle(title).setDescription(text.slice(0, 4000)).setTimestamp(now);
    if (ctx.config.logChannelId && client) {
      const ch = await client.channels.fetch(ctx.config.logChannelId).catch(() => null);
      if (ch && typeof ch.send === 'function') await ch.send({ embeds: [e] }).catch(() => {});
    }
    const ids = String(ctx.addons.settings('health').dmIds || '').split(',').map((x) => x.trim()).filter((x) => /^\d{15,25}$/.test(x));
    for (const id of ids) {
      const user = client && client.users ? await client.users.fetch(id).catch(() => null) : null;
      if (user) await user.send({ embeds: [e] }).catch(() => {});
    }
    console.warn(`[health] ${e.data.title}`);
  }
  return alerts;
}

module.exports = { runChecks, checkHealth, isRobloxSide, OUTAGE_ALERT_MS };
