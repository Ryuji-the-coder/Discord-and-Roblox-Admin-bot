'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { community } = require('../../extras');
const { xs } = require('../../extras/store');
const C = require('../../staffplus/common');

module.exports = {
  access: 'everyone',
  addon: 'reviews',
  data: new SlashCommandBuilder()
    .setName('review')
    .setDescription('Review your visit to the cafe')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('stars').setDescription('1 to 5 stars').setRequired(true).addChoices(...[5, 4, 3, 2, 1].map((n) => ({ name: `${'★'.repeat(n)}${'☆'.repeat(5 - n)} (${n})`, value: n }))))
    .addStringOption((o) => o.setName('comment').setDescription('What was your visit like?').setRequired(true).setMinLength(5).setMaxLength(600)),

  async execute(interaction, ctx) {
    const s = ctx.addons.settings('reviews');
    const link = C.linkOf(ctx, interaction.user.id);
    if (s.mustVerify && !link) throw new UserError('Link your Roblox account first: type `/verify` with your Roblox username.');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const r = community.addReview(ctx, { guildId: interaction.guildId, userId: interaction.user.id, name: link ? link.name : interaction.member.displayName, starsGiven: interaction.options.getInteger('stars', true), text: interaction.options.getString('comment', true) });
    const msg = await C.post(interaction.client, s.channelId, community.reviewMessage(ctx, r));
    if (msg) {
      r.channelId = msg.channelId || s.channelId;
      r.messageId = msg.id;
      xs(ctx).save();
    }
    return interaction.editReply({ embeds: [embed(COLORS.ok, 'Thank you for your review! ☕', msg ? `It's been posted in <#${r.channelId}>.` : 'It has been saved.')] });
  },
};
