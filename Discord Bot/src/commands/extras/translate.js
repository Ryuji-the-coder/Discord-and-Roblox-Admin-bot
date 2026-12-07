'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { owner } = require('../../extras');

module.exports = {
  access: 'host',
  addon: 'translate',
  data: new SlashCommandBuilder()
    .setName('translate')
    .setDescription('Translate your reply into another language (only you see it, to copy)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('text').setDescription('What you want to say').setRequired(true).setMaxLength(1500))
    .addStringOption((o) => o.setName('to').setDescription('Which language').setRequired(true).addChoices(...owner.LANGUAGES.map(([value, name]) => ({ name, value })))),

  async execute(interaction, ctx) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const to = interaction.options.getString('to', true);
    const r = await owner.translate(ctx, interaction.options.getString('text', true), to);
    const name = (owner.LANGUAGES.find(([v]) => v === to) || [])[1] || to;
    return interaction.editReply({ embeds: [embed(COLORS.info, `In ${name}`, `Copy this:\n\`\`\`\n${r.text.replace(/`/g, "'").slice(0, 3800)}\n\`\`\``)] });
  },
};
