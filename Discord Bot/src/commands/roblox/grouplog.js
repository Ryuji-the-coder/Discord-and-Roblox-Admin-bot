'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { COLORS, embed, unixTime } = require('../../util');

// value = the name Roblox's audit log uses for the filter
const ACTIONS = [
  { name: 'Rank changes', value: 'ChangeRank' },
  { name: 'Members removed (kicked)', value: 'RemoveMember' },
  { name: 'Join requests accepted', value: 'AcceptJoinRequest' },
  { name: 'Join requests declined', value: 'DeclineJoinRequest' },
];

/** One audit-log entry as a line. Roblox's "description" differs per action, so read it defensively. */
function line(entry) {
  const actorUser = (entry.actor && entry.actor.user) || {};
  const actor = actorUser.username || actorUser.name || actorUser.displayName || 'Unknown';
  const d = entry.description && typeof entry.description === 'object' ? entry.description : {};
  const when = entry.created ? unixTime(entry.created) : null;

  let text = `**${escapeMarkdown(String(actor))}** · ${escapeMarkdown(String(entry.actionType || 'Unknown action'))}`;
  if (d.TargetName) text += ` · ${escapeMarkdown(String(d.TargetName))}`;
  if (d.OldRoleSetName && d.NewRoleSetName) text += ` (${escapeMarkdown(String(d.OldRoleSetName))} → ${escapeMarkdown(String(d.NewRoleSetName))})`;
  if (when) text += ` · <t:${when}:R>`;
  return `• ${text}`;
}

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('grouplog')
    .setDescription("Roblox group: show the group's own audit log (who did what, newest first)")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('staff').setDescription('Only show actions done BY this Roblox user').setMaxLength(40))
    .addStringOption((o) => o.setName('action').setDescription('Only show one kind of action').addChoices(...ACTIONS)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const staffInput = interaction.options.getString('staff');
    const actionType = interaction.options.getString('action');
    const staff = staffInput ? await findUser(ctx, staffInput) : null;

    const { entries, more } = await ctx.roblox.getAuditLog({ actionType, actorId: staff ? staff.id : null, limit: 25 });

    const filters = [];
    if (staff) filters.push(`by @${escapeMarkdown(String(staff.name))}`);
    if (actionType) filters.push((ACTIONS.find((a) => a.value === actionType) || { name: actionType }).name.toLowerCase());
    const title = `Group audit log${filters.length ? ` (${filters.join(', ')})` : ''}`.slice(0, 250);

    const body = entries.length ? entries.map(line).join('\n').slice(0, 4000) : 'No matching entries.';
    const result = embed(COLORS.info, title, body);
    if (more) result.setFooter({ text: 'Showing the 25 most recent entries' });
    await interaction.editReply({ embeds: [result] });
  },
};
