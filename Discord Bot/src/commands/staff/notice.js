'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const { UserError } = require('../../errors');
const { community, C } = require('../../staffplus');

module.exports = {
  access: 'ranking',
  addon: 'community',
  data: new SlashCommandBuilder()
    .setName('notice')
    .setDescription('Post an important notice with an "I\'ve read this" button')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('title').setDescription('e.g. New uniform rules').setRequired(true).setMaxLength(150)),

  async execute(interaction, ctx) {
    const title = interaction.options.getString('title', true);
    const modal = new ModalBuilder().setCustomId(`notice-${interaction.id}`).setTitle('Write the notice');
    modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('text').setLabel(title.slice(0, 45)).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(3500)));
    await interaction.showModal(modal);
    const sent = await interaction.awaitModalSubmit({ time: 15 * 60_000, filter: (m) => m.customId === `notice-${interaction.id}` }).catch(() => null);
    if (!sent) return;
    const n = community.makeNotice(ctx, { title, text: sent.fields.getTextInputValue('text'), by: interaction.user.tag });
    if (!interaction.channel || typeof interaction.channel.send !== 'function') throw new UserError("Can't post here.");
    const msg = await interaction.channel.send(community.noticeMessage(n)).catch(() => null);
    if (!msg) return sent.reply({ content: "The bot can't post in this channel.", flags: MessageFlags.Ephemeral });
    n.channelId = msg.channelId;
    n.messageId = msg.id;
    C.sp(ctx).save();
    return sent.reply({ content: 'Notice posted. People confirm with the button on it.', flags: MessageFlags.Ephemeral });
  },
};
