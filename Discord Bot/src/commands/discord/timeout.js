'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { checkTarget, finish, auditReason } = require('../../discordActions');
const { COLORS, NO_REASON } = require('../../util');

const DURATIONS = [
  { name: '1 minute', value: 1 },
  { name: '5 minutes', value: 5 },
  { name: '10 minutes', value: 10 },
  { name: '30 minutes', value: 30 },
  { name: '1 hour', value: 60 },
  { name: '6 hours', value: 360 },
  { name: '12 hours', value: 720 },
  { name: '1 day', value: 1440 },
  { name: '3 days', value: 4320 },
  { name: '1 week', value: 10080 },
];

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Discord: stop a member from chatting for a while')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Who to time out').setRequired(true))
    .addIntegerOption((o) => o.setName('duration').setDescription('How long').setRequired(true).addChoices(...DURATIONS))
    .addStringOption((o) => o.setName('reason').setDescription('Why').setMaxLength(300)),

  async execute(interaction, ctx) {
    const member = interaction.options.getMember('member');
    const minutes = interaction.options.getInteger('duration', true);
    const reason = interaction.options.getString('reason') || NO_REASON;
    const problem = checkTarget(interaction, member, 'time out');
    if (problem) return interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    await member.timeout(minutes * 60_000, auditReason(interaction, reason));
    const label = (DURATIONS.find((d) => d.value === minutes) || { name: `${minutes} minutes` }).name;
    const until = Math.floor((Date.now() + minutes * 60_000) / 1000);
    await finish(interaction, ctx, {
      action: 'Timed out',
      user: member.user,
      reason,
      details: `${label} (ends <t:${until}:R>)`,
      color: COLORS.warn,
    });
  },
};
