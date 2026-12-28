'use strict';

/**
 * Add-on: ban sync between the Roblox group and your Discord servers.
 *  - Group ban → Discord ban in every one of our servers (for people linked with /verify).
 *  - Group unban → Discord unban.
 *  - Optional: Discord ban → group ban.
 * Works for bans from Discord commands, the dashboard and temp bans, because it
 * watches the bot's own Roblox ban and unban calls.
 */

const { ourServerIds } = require('../servers');
const banNotice = require('../features/banNotice');

const recentlyOurs = new Map(); // discordId -> time we banned/unbanned them (ignore Discord's echo)

function linkedDiscord(ctx, robloxId) {
  return ctx.links ? ctx.links.findByRoblox(robloxId) : null;
}

/** Bans or unbans one Discord account in every one of our servers. */
async function discordAll(ctx, client, discordId, ban, reason) {
  const results = [];
  for (const id of ourServerIds(ctx)) {
    const guild = client && client.guilds ? client.guilds.cache.get(id) : null;
    if (!guild) continue;
    recentlyOurs.set(String(discordId), Date.now());
    try {
      if (ban) await guild.bans.create(String(discordId), { reason: String(reason || 'Banned from the Roblox group').slice(0, 400) });
      else await guild.bans.remove(String(discordId), 'Unbanned from the Roblox group');
      results.push({ guild: guild.name, ok: true });
    } catch (err) {
      // already unbanned is fine
      if (!ban && /Unknown Ban/i.test(err.message)) results.push({ guild: guild.name, ok: true });
      else results.push({ guild: guild.name, ok: false, error: /Missing Permissions/i.test(err.message) ? 'the bot needs the Ban Members permission' : err.message });
    }
  }
  return results;
}

/** Wraps the bot's Roblox ban/unban so every group ban or unban is copied to Discord. */
function installBanSync(ctx, client) {
  const rb = ctx.roblox;
  if (!rb || rb.banSyncInstalled || typeof rb.ban !== 'function') return;
  rb.banSyncInstalled = true;
  const groupBan = rb.ban.bind(rb);
  const groupUnban = rb.unban.bind(rb);

  const after = (ban) => (userId) => {
    if (!ctx.addons.enabled('bansync')) return;
    const s = ctx.addons.settings('bansync');
    if (ban ? !s.toDiscord : !s.unban) return;
    const discordId = linkedDiscord(ctx, userId);
    if (!discordId) return;
    // v51: a ban waits until their "you've been banned" message has gone, as the bot can't message them afterwards
    (ban ? banNotice.wait(userId) : Promise.resolve()).then(() => discordAll(ctx, client, discordId, ban, `Banned from the Roblox group (Roblox ID ${userId})`)).then((results) => {
      const bad = results.filter((r) => !r.ok);
      if (bad.length) console.warn(`Ban sync: couldn't ${ban ? 'ban' : 'unban'} Discord user ${discordId} in ${bad.map((r) => `${r.guild} (${r.error})`).join(', ')}.`);
      else if (results.length) console.log(`Ban sync: ${ban ? 'banned' : 'unbanned'} Discord user ${discordId} in ${results.map((r) => r.guild).join(' and ')}.`);
    }).catch(() => {});
  };
  const onBan = after(true);
  const onUnban = after(false);
  rb.ban = async (userId, ...rest) => {
    const r = await groupBan(userId, ...rest);
    onBan(userId);
    return r;
  };
  rb.unban = async (userId, ...rest) => {
    const r = await groupUnban(userId, ...rest);
    onUnban(userId);
    return r;
  };

  // Discord ban → group ban (optional)
  if (client && typeof client.on === 'function') {
    client.on('guildBanAdd', async (ban) => {
      try {
        if (!ctx.addons.enabled('bansync') || !ctx.addons.settings('bansync').toGroup) return;
        if (!ourServerIds(ctx).includes(ban.guild.id)) return;
        const t = recentlyOurs.get(ban.user.id);
        if (t && Date.now() - t < 120_000) return; // a ban the bot made itself
        const link = ctx.links ? ctx.links.get(ban.user.id) : null;
        if (!link) return;
        const already = await rb.getBan(link.robloxId).catch(() => null);
        if (already) return;
        await rb.ban(link.robloxId); // also bans them in our other Discord servers, if that's on
        if (ctx.history) ctx.history.add(link.robloxId, { action: 'Banned', details: `Ban sync: banned in Discord server ${ban.guild.name}`, name: link.name, moderatorId: 'bansync', moderatorTag: 'Ban sync' });
        console.log(`Ban sync: banned @${link.name} from the Roblox group (Discord ban in ${ban.guild.name}).`);
      } catch (err) {
        console.warn(`Ban sync: couldn't ban from the group: ${err.message}`);
      }
    });
  }
}

module.exports = { installBanSync, discordAll };
