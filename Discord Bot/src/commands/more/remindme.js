'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { chat, guard } = require('../../more');

module.exports = {
  access: 'everyone',
  addon: 'reminders',
  data: new SlashCommandBuilder()
    .setName('remindme')
    .setDescription('Get a DM reminder later')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('in').setDescription('How long from now: 30m, 2h, 1d…').setRequired(true).setMaxLength(12))
    .addStringOption((o) => o.setName('about').setDescription('What to remind you about').setRequired(true).setMaxLength(500)),

  async execute(interaction, ctx) {
    const r = chat.addReminder(ctx, { userId: interaction.user.id, text: interaction.options.getString('about', true), inMs: guard.parseLength(interaction.options.getString('in', true), 365 * 86_400_000) });
    return interaction.reply({ embeds: [embed(COLORS.ok, 'Reminder set ⏰', `I'll DM you <t:${Math.floor(r.at / 1000)}:R> (<t:${Math.floor(r.at / 1000)}:f>). Make sure you allow DMs from this server.`)], flags: MessageFlags.Ephemeral });
  },
};
