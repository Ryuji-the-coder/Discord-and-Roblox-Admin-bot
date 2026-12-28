'use strict';

/** Direct messages the bot sends to Discord members (warnings, bans, staff messages). */

const { EmbedBuilder, escapeMarkdown } = require('discord.js');
const { COLORS, safeText } = require('./util');

/** The moderator's name as it appears in a DM, e.g. "Alex". */
function modName(interaction) {
  const display = interaction.member && interaction.member.displayName;
  return escapeMarkdown(String(display || interaction.user.username || interaction.user.tag));
}

function serverName(interaction) {
  return escapeMarkdown(String(interaction.guild.name));
}

/**
 * Sends a DM to a Discord user or member.
 * Returns true if it was delivered, false if it could not be (DMs closed, a bot,
 * or someone the bot shares no server with). Never throws.
 * title: leave it out for a message with no title.
 * fields: [{ name, value, raw }]  (raw = keep the text's own formatting)
 */
async function sendDm(target, { title, description, fields = [], color = COLORS.warn, footer, timestamp = true }) {
  if (!target || typeof target.send !== 'function') return false;
  if (target.bot || (target.user && target.user.bot)) return false;

  const e = new EmbedBuilder().setColor(color);
  if (title) e.setTitle(String(title).slice(0, 250));
  if (timestamp) e.setTimestamp();
  if (description) e.setDescription(String(description).slice(0, 4000));
  for (const field of fields) {
    if (!field.value) continue;
    e.addFields({ name: field.name, value: field.raw ? String(field.value).slice(0, 1000) : safeText(field.value, 1000) });
  }
  if (footer) e.setFooter({ text: String(footer).slice(0, 200) });

  try {
    await target.send({ embeds: [e] });
    return true;
  } catch {
    return false;
  }
}

/** One line for the moderator saying whether the DM got through. */
function dmStatus(delivered, user) {
  return delivered ? `Sent to <@${user.id}>` : `Could not be delivered to <@${user.id}> (their DMs are closed)`;
}

/**
 * For Roblox commands, which act on a Roblox username: DM the Discord member picked
 * in the optional "notify" option, or else the account linked with /verify.
 * Returns the status line, or null when "notify" was left empty.
 */
async function notifyOption(interaction, message, { ctx, robloxUserId } = {}) {
  let user = interaction.options.getUser('notify');
  if (!user && ctx && ctx.links && robloxUserId) {
    // Nobody picked: use the Discord account linked to this Roblox account with /verify.
    const discordId = ctx.links.findByRoblox(robloxUserId);
    if (discordId) user = await interaction.client.users.fetch(discordId).catch(() => null);
  }
  if (!user) return null;
  return dmStatus(await sendDm(user, message), user);
}

/** Adds the shared "notify" option to a Roblox command. */
function addNotifyOption(builder) {
  return builder.addUserOption((o) => o.setName('notify').setDescription('Their Discord account, to tell them by DM (automatic if they used /verify)'));
}

module.exports = { modName, serverName, sendDm, dmStatus, notifyOption, addNotifyOption };
