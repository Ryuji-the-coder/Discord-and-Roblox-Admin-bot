'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { community, C } = require('../../staffplus');

module.exports = {
  access: 'ranking',
  addon: 'community',
  data: new SlashCommandBuilder()
    .setName('event')
    .setDescription('Post an event with Going / Maybe / Can\'t buttons')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('title').setDescription('e.g. Staff meeting').setRequired(true).setMaxLength(100))
    .addStringOption((o) => o.setName('when').setDescription('UK time, e.g. "Sat 18:00", "tomorrow 7pm" or "25/12 18:00"').setRequired(true).setMaxLength(30))
    .addStringOption((o) => o.setName('details').setDescription('Optional').setMaxLength(1000)),

  async execute(interaction, ctx) {
    const at = community.parseWhen(interaction.options.getString('when', true));
    const ev = community.makeEvent(ctx, { title: interaction.options.getString('title', true), at, details: interaction.options.getString('details'), by: interaction.user.tag });
    if (!interaction.channel || typeof interaction.channel.send !== 'function') throw new UserError("Can't post here.");
    const msg = await interaction.channel.send(community.eventMessage(ev)).catch(() => null);
    if (!msg) throw new UserError("The bot can't post in this channel.");
    ev.channelId = msg.channelId;
    ev.messageId = msg.id;
    C.sp(ctx).save();
    return interaction.reply({ content: `Event posted for <t:${Math.floor(at / 1000)}:F>. Everyone going (or maybe) gets a DM an hour before.`, flags: MessageFlags.Ephemeral });
  },
};
