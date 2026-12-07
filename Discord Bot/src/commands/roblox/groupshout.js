'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { COLORS, confirm, embed, safeText, sendLog } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('groupshout')
    .setDescription('Roblox group: post the group shout (the message at the top of the group page)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('message').setDescription('The shout (max 255 characters)').setRequired(true).setMaxLength(255)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const message = interaction.options.getString('message', true).trim();

    const prompt = embed(COLORS.info, 'Post this as the group shout?', safeText(message, 255)).setFooter({ text: 'It replaces the current shout' });
    if (!(await confirm(interaction, { embed: prompt, confirmLabel: 'Post shout' }))) return;

    await require('../../groupShout').postShout(ctx, message);

    const result = embed(COLORS.ok, 'Group shout posted', safeText(message, 255))
      .setURL(`https://www.roblox.com/communities/${ctx.config.groupId}`)
      .setFooter({ text: `By ${interaction.user.tag}` });
    await interaction.editReply({ embeds: [result], components: [] });
    await sendLog(ctx, interaction, { action: 'Roblox group: shout posted', target: 'Group shout', details: safeText(message, 255) });
  },
};
