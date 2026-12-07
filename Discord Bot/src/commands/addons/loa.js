'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed, sendLog } = require('../../util');
const { parseDay, dayText, postRequest, endLeave, STATUS } = require('../../addons/loa');

module.exports = {
  access: 'host',
  addon: 'loa',
  data: new SlashCommandBuilder()
    .setName('loa')
    .setDescription('Leave of absence: ask for time off, or end it early')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('request').setDescription('Ask for leave')
      .addStringOption((o) => o.setName('from').setDescription('First day, e.g. 24/12 or today').setRequired(true).setMaxLength(12))
      .addStringOption((o) => o.setName('until').setDescription('Last day, e.g. 2/1 or 2/1/2027').setRequired(true).setMaxLength(12))
      .addStringOption((o) => o.setName('reason').setDescription('Why (only managers see this)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('end').setDescription('End your leave early (or cancel your request)'))
    .addSubcommand((s) => s.setName('status').setDescription('See your leave')),

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const mine = ctx.loa.list().filter((x) => x.discordId === interaction.user.id);
    if (sub === 'status') {
      const lines = mine.slice(0, 5).map((x) => `• ${dayText(x.start)} → ${dayText(x.end)}: **${STATUS[x.status]}**`);
      await interaction.editReply({ embeds: [embed(COLORS.info, 'Your leave', lines.length ? lines.join('\n') : 'You have no leave requests.')] });
      return;
    }
    if (sub === 'end') {
      const current = mine.find((x) => x.status === 'pending' || (x.status === 'approved' && x.end >= Date.now()));
      if (!current) throw new UserError("You don't have any leave to end.");
      const item = await endLeave(ctx, interaction.client, current.id, interaction.user.tag);
      await interaction.editReply({ embeds: [embed(COLORS.ok, item.status === 'cancelled' ? 'Request cancelled' : 'Welcome back!', item.status === 'cancelled' ? 'Your leave request is cancelled.' : 'Your leave has ended.')] });
      return;
    }
    const link = ctx.links.get(interaction.user.id);
    if (!link) throw new UserError('Link your Roblox account first: type `/verify` with your Roblox username.');
    const start = parseDay(interaction.options.getString('from', true));
    const end = parseDay(interaction.options.getString('until', true));
    const item = ctx.loa.add({ discordId: interaction.user.id, robloxId: link.robloxId, name: link.name, start, end, reason: interaction.options.getString('reason', true), guildId: interaction.guildId }, ctx.addons.settings('loa').maxDays);
    const posted = await postRequest(ctx, interaction.client, item);
    await interaction.editReply({ embeds: [embed(COLORS.ok, 'Leave requested', `${dayText(item.start)} to ${dayText(item.end)} (${item.days} day${item.days === 1 ? '' : 's'}).\nA manager will approve or deny it, and you'll get a DM.${posted ? '' : '\n⚠️ The LOA channel could not be found, so tell a manager.'}`)] });
    await sendLog(ctx, interaction, { action: 'Leave of absence requested', target: `${link.name} (<@${interaction.user.id}>)`, details: `${dayText(item.start)} → ${dayText(item.end)}`, color: COLORS.info });
  },
};
