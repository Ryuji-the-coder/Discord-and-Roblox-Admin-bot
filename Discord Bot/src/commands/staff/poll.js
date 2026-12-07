'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { community, C } = require('../../staffplus');

module.exports = {
  access: 'ranking',
  addon: 'community',
  data: new SlashCommandBuilder()
    .setName('poll')
    .setDescription('Ask staff a question with buttons')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('question').setDescription('The question').setRequired(true).setMaxLength(200))
    .addStringOption((o) => o.setName('options').setDescription('Split with |, e.g. "Friday | Saturday | Sunday"').setRequired(true).setMaxLength(600))
    .addIntegerOption((o) => o.setName('hours').setDescription('How long it stays open (default 24)').setMinValue(1).setMaxValue(336))
    .addBooleanOption((o) => o.setName('anonymous').setDescription('Hide who voted for what'))
    .addBooleanOption((o) => o.setName('everyone').setDescription('Let everyone vote, not just staff')),

  async execute(interaction, ctx) {
    const poll = community.makePoll(ctx, { question: interaction.options.getString('question', true), options: interaction.options.getString('options', true), hours: interaction.options.getInteger('hours') || 24, anonymous: Boolean(interaction.options.getBoolean('anonymous')), by: interaction.user.tag, staffOnly: !interaction.options.getBoolean('everyone') });
    if (!interaction.channel || typeof interaction.channel.send !== 'function') throw new UserError("Can't post here.");
    const msg = await interaction.channel.send(community.pollMessage(poll)).catch(() => null);
    if (!msg) throw new UserError("The bot can't post in this channel.");
    poll.channelId = msg.channelId;
    poll.messageId = msg.id;
    C.sp(ctx).save();
    return interaction.reply({ content: 'Poll posted. Results update live, and it closes by itself.', flags: MessageFlags.Ephemeral });
  },
};
