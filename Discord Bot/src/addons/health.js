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
  const out = { cookie: null, apikey: null, errors: {} };
  try {
    await ctx.roblox.getSelf({ fresh: true });
    out.cookie = true;
  } catch (err) {
    out.cookie = false;
    out.errors.cookie = err.message;
  }
  if (ctx.cloud && ctx.cloud.configured && ctx.config.universeId) {
    try {
      await ctx.cloud.request('GET', `/cloud/v2/universes/${ctx.config.universeId}/user-restrictions?maxPageSize=1`);
      out.apikey = true;
    } catch (err) {
      out.apikey = false;
      out.errors.apikey = err.message;
    }
  }
  return out;
}

/** Runs the checks and sends alerts for anything that changed. Returns the alerts sent. */
async function checkHealth(ctx, client) {
  if (!ctx.addons.enabled('health')) return [];
  const now = await runChecks(ctx);
  const before = ctx.addonState.get('health', {});
  const alerts = [];
  for (const key of ['cookie', 'apikey']) {
    if (now[key] === null) continue;
    const was = before[key];
    if (was === now[key] || (was === undefined && now[key])) continue; // no change (and don't celebrate the first check)
    alerts.push({ key, ok: now[key], error: now.errors[key] || '' });
  }
  ctx.addonState.set('health', { cookie: now.cookie, apikey: now.apikey, at: Date.now() });
  for (const a of alerts) {
    const e = new EmbedBuilder()
      .setColor(a.ok ? COLORS.ok : COLORS.danger)
      .setTitle(a.ok ? `✅ ${NAMES[a.key]} is working again` : `⚠️ ${NAMES[a.key]} has stopped working`)
      .setDescription(a.ok ? 'Everything that needed it works again.' : `${a.error}\n\n**How to fix it:** ${FIXES[a.key]}`.slice(0, 4000))
      .setTimestamp();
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

module.exports = { runChecks, checkHealth };
