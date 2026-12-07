'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, ChannelType } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { chat, ms } = require('../../more');

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

module.exports = {
  access: 'groupmod',
  addon: 'channelhours',
  data: new SlashCommandBuilder()
    .setName('channelhours')
    .setDescription('Open and close a channel at set times')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('set').setDescription('Set opening hours for a channel (UK time)')
      .addChannelOption((o) => o.setName('channel').setDescription('Which channel').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption((o) => o.setName('open').setDescription('Opens at, e.g. 18:00').setRequired(true).setMaxLength(5))
      .addStringOption((o) => o.setName('close').setDescription('Closes at, e.g. 21:00').setRequired(true).setMaxLength(5))
      .addStringOption((o) => o.setName('days').setDescription('e.g. mon, wed, fri or weekends (default: every day)').setMaxLength(60)))
    .addSubcommand((s) => s.setName('remove').setDescription('Stop opening and closing a channel')
      .addChannelOption((o) => o.setName('channel').setDescription('Which channel').setRequired(true)))
    .addSubcommand((s) => s.setName('list').setDescription('Channels with opening hours')),

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'list') {
      const list = ms(ctx).hours.filter((h) => h.guildId === interaction.guildId);
      return interaction.reply({ embeds: [embed(COLORS.info, 'Channel opening hours', list.length ? list.map((h) => `<#${h.channelId}>: ${h.open}–${h.close}, ${h.days.length === 7 ? 'every day' : h.days.map((d) => DAYS[d]).join(', ')} (${h.state || 'checking'})`).join('\n') : 'None set.')], flags: MessageFlags.Ephemeral });
    }
    const ch = interaction.options.getChannel('channel', true);
    if (sub === 'remove') {
      const before = ms(ctx).hours.length;
      const h = ms(ctx).hours.find((x) => x.channelId === ch.id);
      ms(ctx).hours = ms(ctx).hours.filter((x) => x.channelId !== ch.id);
      if (ms(ctx).hours.length === before) throw new UserError("That channel doesn't have opening hours.");
      ms(ctx).save();
      if (h && h.state === 'closed' && ch.permissionOverwrites) await ch.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: null }).catch(() => {});
      return interaction.reply({ embeds: [embed(COLORS.ok, 'Opening hours removed', `<#${ch.id}> stays open now.`)], flags: MessageFlags.Ephemeral });
    }
    const text = String(interaction.options.getString('days') || '').toLowerCase();
    const days = !text || /every|daily/.test(text) ? [0, 1, 2, 3, 4, 5, 6] : /weekend/.test(text) ? [0, 6] : /weekday/.test(text) ? [1, 2, 3, 4, 5] : DAYS.map((d, i) => (text.includes(d) ? i : -1)).filter((i) => i >= 0);
    if (!days.length) throw new UserError('Days look like "mon, wed, fri", "weekends" or "every day".');
    const pad = (v) => String(v || '').trim().padStart(5, '0');
    const h = chat.addHours(ctx, { guildId: interaction.guildId, channelId: ch.id, open: pad(interaction.options.getString('open', true)), close: pad(interaction.options.getString('close', true)), days });
    return interaction.reply({ embeds: [embed(COLORS.ok, 'Opening hours set', `<#${ch.id}> opens at **${h.open}** and closes at **${h.close}** (UK time). It changes within a minute.`)], flags: MessageFlags.Ephemeral });
  },
};
