'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { reports, C } = require('../../more');

module.exports = {
  access: 'everyone',
  addon: 'privacy',
  data: new SlashCommandBuilder()
    .setName('mydata')
    .setDescription('See what the bot keeps about you, and delete the optional bits')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    const lines = reports.myData(ctx, interaction.user.id);
    const text = `${lines.length ? lines.join('\n') : 'Nothing optional is saved about you.'}\n\n**Always kept:** moderation records (warnings, strikes, bans, notes), staff shift history and ticket records, because the team needs them to keep the community safe. Ask a manager if you think something is wrong.`;
    return interaction.reply({
      embeds: [embed(COLORS.info, 'What the bot keeps about you', text)],
      components: lines.length ? [C.row(C.btn(`ao|privacy|forget|${interaction.user.id}`, 'Delete the optional bits', C.ButtonStyle.Danger))] : [],
      flags: MessageFlags.Ephemeral,
    });
  },
};
