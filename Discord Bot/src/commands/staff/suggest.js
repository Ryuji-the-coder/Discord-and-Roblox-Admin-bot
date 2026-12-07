'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { mod, C } = require('../../staffplus');

module.exports = {
  access: 'host',
  addon: 'suggestions',
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Send an idea or a concern to the suggestion box')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('idea').setDescription('Your idea or concern').setRequired(true).setMaxLength(1500))
    .addBooleanOption((o) => o.setName('anonymous').setDescription('Hide your name (if allowed)')),

  async execute(interaction, ctx) {
    const s = ctx.addons.settings('suggestions');
    if (!s.channelId) throw new UserError('Ask a manager to pick a channel for the suggestion box.');
    const anonymous = Boolean(interaction.options.getBoolean('anonymous')) && s.anonymous;
    if (interaction.options.getBoolean('anonymous') && !s.anonymous) throw new UserError('Anonymous suggestions are turned off here.');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const x = mod.addSuggestion(ctx, { text: interaction.options.getString('idea', true), by: interaction.user.id, byName: interaction.user.tag, anonymous });
    const msg = await C.post(interaction.client, s.channelId, mod.suggestionMessage(x));
    if (msg) {
      x.channelId = msg.channelId || s.channelId;
      x.messageId = msg.id;
      C.sp(ctx).save();
    }
    return interaction.editReply({ embeds: [embed(COLORS.ok, 'Thanks for your suggestion!', `${msg ? 'It has been posted' : 'It has been saved (the channel could not be found)'}${anonymous ? ' without your name' : ''}. Managers can mark it planned, done or declined.`)] });
  },
};
