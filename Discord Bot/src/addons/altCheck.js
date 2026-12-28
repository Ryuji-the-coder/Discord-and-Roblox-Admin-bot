'use strict';

/**
 * Add-on: new account warnings.
 *  - Someone joins a Discord server with a brand-new Discord account → staff are warned.
 *  - /verify refuses Roblox accounts younger than a set number of days.
 */

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../util');
const { UserError } = require('../errors');

const DAY = 86_400_000;

async function onJoinCheck(ctx, member, now = Date.now()) {
  if (!ctx.addons.enabled('altcheck')) return false;
  const s = ctx.addons.settings('altcheck');
  if (!s.discordDays || !member.user || member.user.bot) return false;
  const days = Math.floor((now - member.user.createdTimestamp) / DAY);
  if (days >= s.discordDays) return false;
  const id = s.channelId || ctx.config.logChannelId;
  const ch = id && member.client ? await member.client.channels.fetch(id).catch(() => null) : null;
  if (!ch || typeof ch.send !== 'function') return false;
  const linked = ctx.links ? ctx.links.get(member.id) : null;
  const e = new EmbedBuilder()
    .setColor(COLORS.warn)
    .setTitle('New Discord account joined')
    .setDescription(`<@${member.id}> (${member.user.tag}) joined with a Discord account that is only **${days} day${days === 1 ? '' : 's'} old**. It may be an alt account.${linked ? `\nLinked Roblox account: **@${linked.name}**.` : ''}`)
    .setFooter({ text: `Discord ID ${member.id}` })
    .setTimestamp();
  await ch.send({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
  return true;
}

/** For /verify: throws if the Roblox account is too new. */
async function checkRobloxAge(ctx, robloxId, now = Date.now()) {
  if (!ctx.addons || !ctx.addons.enabled('altcheck')) return;
  const min = ctx.addons.settings('altcheck').robloxDays;
  if (!min) return;
  const u = await ctx.roblox.getUserById(robloxId).catch((err) => {
    // v52.2: "can't check" used to let too-new accounts through
    if (require('../outbox').notAnswering(err)) throw err;
    return null;
  });
  const t = u && u.created ? Date.parse(u.created) : NaN;
  if (!Number.isFinite(t)) return;
  const days = Math.floor((now - t) / DAY);
  if (days < min) throw new UserError(`That Roblox account is only ${days} day${days === 1 ? '' : 's'} old. Accounts must be at least ${min} days old to link here. Ask a staff member if you think this is a mistake.`);
}

module.exports = { onJoinCheck, checkRobloxAge };
