'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, ChannelType } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { community } = require('../../extras');
const { xs } = require('../../extras/store');

module.exports = {
  access: 'ranking',
  addon: 'giveaways',
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Run a giveaway with an Enter button')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('start').setDescription('Start a giveaway')
      .addStringOption((o) => o.setName('prize').setDescription('e.g. 500 Robux or a VIP game pass').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('length').setDescription('How long: 30m, 2h, 1d, 1d12h…').setRequired(true).setMaxLength(12))
      .addIntegerOption((o) => o.setName('winners').setDescription('How many winners (default 1)').setMinValue(1).setMaxValue(20))
      .addChannelOption((o) => o.setName('channel').setDescription('Where to post it (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s.setName('end').setDescription('End a giveaway now and draw the winners')
      .addStringOption((o) => o.setName('giveaway').setDescription('Which one').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('reroll').setDescription('Draw new winners for a giveaway that has ended')
      .addStringOption((o) => o.setName('giveaway').setDescription('Which one').setRequired(true).setAutocomplete(true))),

  async autocomplete(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const list = xs(ctx).giveaways.filter((g) => g.guildId === interaction.guildId && (sub === 'end' ? !g.ended : g.ended)).slice(-25).reverse();
    if (!list.length) return interaction.respond([{ name: sub === 'end' ? 'ℹ️ No giveaways running' : 'ℹ️ No giveaways have ended yet', value: 'none' }]);
    return interaction.respond(list.map((g) => ({ name: `${g.prize} (${g.entrants.length} entries)`.slice(0, 100), value: g.id })));
  },

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'start') {
      const ms = community.parseDuration(interaction.options.getString('length', true));
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      if (!channel || typeof channel.send !== 'function') throw new UserError("Can't post in that channel.");
      const g = community.makeGiveaway(ctx, { guildId: interaction.guildId, prize: interaction.options.getString('prize', true), durationMs: ms, winners: interaction.options.getInteger('winners') || 1, by: interaction.user.tag });
      const msg = await channel.send(community.giveawayMessage(g)).catch(() => null);
      if (!msg) throw new UserError("The bot can't post in that channel.");
      g.channelId = msg.channelId || channel.id;
      g.messageId = msg.id;
      xs(ctx).save();
      return interaction.reply({ embeds: [embed(COLORS.ok, 'Giveaway started', `Posted in <#${g.channelId}>. It ends <t:${Math.floor(g.endsAt / 1000)}:R> and draws the winners by itself.`)], flags: MessageFlags.Ephemeral });
    }
    const g = xs(ctx).giveaways.find((x) => x.id === interaction.options.getString('giveaway', true) && x.guildId === interaction.guildId);
    if (!g) throw new UserError('Pick a giveaway from the list.');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (sub === 'end' && g.ended) throw new UserError('That giveaway has already ended.');
    if (sub === 'reroll' && !g.ended) throw new UserError("That giveaway hasn't ended yet.");
    const winners = await community.endGiveaway(ctx, interaction.client, g, { reroll: sub === 'reroll' });
    return interaction.editReply({ embeds: [embed(COLORS.ok, sub === 'end' ? 'Giveaway ended' : 'New winners drawn', winners.length ? `Winner${winners.length === 1 ? '' : 's'}: ${winners.map((id) => `<@${id}>`).join(', ')}` : 'Nobody left to draw.')] });
  },
};
