'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { checkTarget, finish } = require('../../discordActions');
const { COLORS } = require('../../util');
const { modName, serverName, sendDm } = require('../../notify');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Discord: give a member a warning (saved, and sent to them by DM with your name)')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Who to warn').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('What the warning is for').setRequired(true).setMaxLength(300)),

  async execute(interaction, ctx) {
    const member = interaction.options.getMember('member');
    const reason = interaction.options.getString('reason', true);
    let problem = checkTarget(interaction, member, 'warn');
    if (!problem && member.user.bot) problem = "Bots can't be warned.";
    if (problem) return interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    const total = ctx.warnings.add(member.id, {
      reason,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
    });

    const delivered = await sendDm(member, {
      title: 'You have been warned',
      description: `**${modName(interaction)}** warned you in **${serverName(interaction)}**.`,
      fields: [{ name: 'Warning', value: reason }],
      color: COLORS.warn,
    });

    await finish(interaction, ctx, {
      action: 'Warned',
      user: member.user,
      reason,
      details: `Warning #${total} for this member · ${delivered ? 'they were told by DM' : "couldn't DM them (their DMs are closed)"}`,
      color: COLORS.warn,
    });
  },
};
