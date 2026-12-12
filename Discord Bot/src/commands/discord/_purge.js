'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { COLORS, sendLog } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('purge')
    .setDescription('Discord: bulk-delete recent messages in this channel')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption((o) => o.setName('amount').setDescription('How many messages (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName('user').setDescription('Only delete messages from this user')),

  async execute(interaction, ctx) {
    const amount = interaction.options.getInteger('amount', true);
    const user = interaction.options.getUser('user');
    const channel = interaction.channel;
    if (!channel || typeof channel.bulkDelete !== 'function') {
      return interaction.reply({ content: "Messages can't be bulk-deleted in this kind of channel.", flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let deleted;
    if (user) {
      // Look through the last 100 messages and take this user's most recent ones.
      const recent = await channel.messages.fetch({ limit: 100 });
      const theirs = [...recent.filter((m) => m.author.id === user.id).values()].slice(0, amount);
      deleted = theirs.length ? (await channel.bulkDelete(theirs, true)).size : 0;
    } else {
      deleted = (await channel.bulkDelete(amount, true)).size;
    }

    const note = deleted < amount ? ' Discord only allows bulk-deleting messages newer than 14 days, and for one user I only look at the last 100 messages.' : '';
    await interaction.editReply({ content: `Deleted ${deleted} message${deleted === 1 ? '' : 's'}${user ? ` from ${user.tag}` : ''}.${note}` });

    if (deleted) {
      await sendLog(ctx, interaction, {
        action: 'Discord: messages purged',
        target: `<#${channel.id}>`,
        details: `${deleted} message${deleted === 1 ? '' : 's'}${user ? ` from <@${user.id}>` : ''}`,
        color: COLORS.warn,
      });
    }
  },
};
