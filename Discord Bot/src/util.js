'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  escapeMarkdown,
} = require('discord.js');

const COLORS = {
  ok: 0x2ecc71,
  info: 0x3498db,
  warn: 0xf39c12,
  danger: 0xe74c3c,
  neutral: 0x95a5a6,
};

const NO_REASON = 'No reason given';

function profileUrl(userId) {
  return `https://www.roblox.com/users/${userId}/profile`;
}

/** "**Display Name** (@username)" with a link to the Roblox profile. */
function robloxName(user) {
  const display = escapeMarkdown(String(user.displayName || user.name));
  const name = escapeMarkdown(String(user.name));
  return `**${display}** ([@${name}](${profileUrl(user.id)}))`;
}

/** Makes text a user typed safe to show back in a message. */
function safeText(text, max = 60) {
  return escapeMarkdown(String(text || '').slice(0, max));
}

function embed(color, title, description) {
  const e = new EmbedBuilder().setColor(color).setTitle(title);
  if (description) e.setDescription(description);
  return e;
}

function errorEmbed(message) {
  return embed(COLORS.danger, "That didn't work", message);
}

/** True for server Administrators, or members holding one of the given role IDs. */
function hasAccess(interaction, roleIds) {
  if (interaction.memberPermissions && interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) return true;
  return roleIds.length > 0 && interaction.member.roles.cache.hasAny(...roleIds);
}

/**
 * Shows Confirm / Cancel buttons on an already-deferred reply.
 * Resolves true only if the person who ran the command presses Confirm within 30 s.
 */
async function confirm(interaction, { embed: promptEmbed, confirmLabel }) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('confirm').setLabel(confirmLabel).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );
  const message = await interaction.editReply({ embeds: [promptEmbed], components: [row] });

  let click;
  try {
    click = await message.awaitMessageComponent({
      componentType: ComponentType.Button,
      time: 30_000,
      filter: (i) => {
        if (i.user.id === interaction.user.id) return true;
        i.reply({ content: 'Only the person who ran the command can press this.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return false;
      },
    });
  } catch {
    await interaction
      .editReply({ embeds: [embed(COLORS.neutral, 'Timed out', 'No button was pressed, so nothing was changed.')], components: [] })
      .catch(() => {});
    return false;
  }

  await click.deferUpdate();
  if (click.customId === 'confirm') return true;
  await interaction.editReply({ embeds: [embed(COLORS.neutral, 'Cancelled', 'Nothing was changed.')], components: [] });
  return false;
}

/** Builds one log-channel entry. */
let caseHook = null; // case numbers add-on (plus/safety.js)
function setCaseHook(fn) {
  caseHook = fn;
}

function buildLogEmbed({ action, target, by, reason, details, color = COLORS.info }) {
  const e = new EmbedBuilder()
    .setColor(color)
    .setTitle(action)
    .addFields({ name: 'Target', value: target, inline: true }, { name: 'By', value: by, inline: true })
    .setTimestamp();
  if (details) e.addFields({ name: 'Details', value: details });
  if (reason) e.addFields({ name: 'Reason', value: safeText(reason, 300) });
  let n = null;
  try {
    n = caseHook ? caseHook({ action, target, by, reason, details }) : null;
  } catch {
    n = null;
  }
  if (n) e.setFooter({ text: `Case #${n}` });
  return e;
}

/** Sends an entry to the log channel, if one is set. Never throws. */
async function postLog(client, config, logEmbed) {
  try {
    require('./handler').markLogged();
  } catch {
    // not inside a command
  }
  const channelId = config.logChannelId;
  if (channelId) {
    try {
      const channel = await client.channels.fetch(channelId);
      if (!channel || typeof channel.send !== 'function') throw new Error('not a text channel');
      await channel.send({ embeds: [logEmbed] });
    } catch (err) {
      console.warn(`[log] Couldn't post to the log channel (${channelId}): ${err.message}`);
    }
  }
  // v46: also kept for the dashboard's Bot log, and copied to any "every log" channel (e.g. HR)
  try {
    await require('./features/botLog').afterLog(config, logEmbed);
  } catch (err) {
    console.warn(`[log] ${err.message}`);
  }
}

/** Posts a record of an action someone ran to the log channel. Never throws. */
async function sendLog(ctx, interaction, { action, target, reason, details, color = COLORS.info }) {
  const by = `<@${interaction.user.id}> (${escapeMarkdown(interaction.user.tag)})`;
  await postLog(interaction.client, ctx.config, buildLogEmbed({ action, target, by, reason, details, color }));
}

/** Seconds-since-1970 for Discord's <t:...> time tags, or null if the date is unreadable. */
function unixTime(value) {
  const ms = typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

module.exports = {
  setCaseHook,
  COLORS,
  NO_REASON,
  buildLogEmbed,
  postLog,
  unixTime,
  confirm,
  embed,
  errorEmbed,
  hasAccess,
  profileUrl,
  robloxName,
  safeText,
  sendLog,
};
