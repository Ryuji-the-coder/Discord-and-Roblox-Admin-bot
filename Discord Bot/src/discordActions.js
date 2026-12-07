'use strict';

const { escapeMarkdown } = require('discord.js');
const { COLORS, embed, safeText, sendLog } = require('./util');

const CAPABILITY = { kick: 'kickable', ban: 'bannable', 'time out': 'moderatable' };

/**
 * Checks whether the person running the command, and the bot, may act on this
 * server member. Returns a message explaining the problem, or null if fine.
 */
function checkTarget(interaction, member, verb) {
  if (!member) return "That user isn't in this server.";
  if (member.id === interaction.user.id) return `You can't ${verb} yourself.`;
  if (member.id === interaction.client.user.id) return `I can't ${verb} myself.`;
  if (member.id === interaction.guild.ownerId) return `You can't ${verb} the server owner.`;

  const runnerIsOwner = interaction.user.id === interaction.guild.ownerId;
  if (!runnerIsOwner && interaction.member.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
    return `You can't ${verb} someone whose top role is the same as or above yours.`;
  }

  const capability = CAPABILITY[verb];
  if (capability && !member[capability]) {
    return `I can't ${verb} them. My bot role must be above their top role (Server Settings > Roles, drag the bot's role higher) and they must not be an Administrator.`;
  }
  return null;
}

function userLabel(user) {
  return `<@${user.id}> (${escapeMarkdown(user.tag)})`;
}

/** Edits the deferred reply with the result and writes it to the log channel. */
async function finish(interaction, ctx, { action, user, reason, details, color = COLORS.warn }) {
  const result = embed(color, action, userLabel(user));
  if (details) result.addFields({ name: 'Details', value: details });
  if (reason) result.addFields({ name: 'Reason', value: safeText(reason, 300) });
  result.setFooter({ text: `By ${interaction.user.tag}` });
  await interaction.editReply({ embeds: [result] });
  await sendLog(ctx, interaction, { action: `Discord: ${action.toLowerCase()}`, target: `${userLabel(user)}\nID ${user.id}`, reason, details, color });
}

/** Reason text saved in Discord's own audit log. */
function auditReason(interaction, reason) {
  return `${reason} (by ${interaction.user.tag})`.slice(0, 500);
}

module.exports = { checkTarget, finish, auditReason, userLabel };
