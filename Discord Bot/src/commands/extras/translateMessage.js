'use strict';

const { UserError } = require('../../errors');
const { ContextMenuCommandBuilder, ApplicationCommandType, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { owner } = require('../../extras');

module.exports = {
  access: 'host',
  addon: 'translate',
  data: new ContextMenuCommandBuilder().setName('Translate to English').setType(ApplicationCommandType.Message).setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const m = interaction.targetMessage;
    const text = [m.content, ...(m.embeds || []).map((e) => [e.title, e.description].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
    if (!text.trim()) throw new UserError("That message has no text to translate.");
    const r = await owner.translate(ctx, text, 'EN-GB');
    return interaction.editReply({ embeds: [embed(COLORS.info, `Translated from ${r.from}`, r.text.slice(0, 4000))] });
  },
};
