'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { guard, ms } = require('../../more');

module.exports = {
  access: 'ranking',
  addon: 'temproles',
  data: new SlashCommandBuilder()
    .setName('temp')
    .setDescription('Give a rank or role for a set time')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('rank').setDescription('Give a group rank for a set time, then put the old one back')
      .addStringOption((o) => o.setName('user').setDescription('Roblox username').setRequired(true).setMaxLength(40))
      .addStringOption((o) => o.setName('rank').setDescription('The temporary rank').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('length').setDescription('How long: 12h, 7d, 2w…').setRequired(true).setMaxLength(12))
      .addStringOption((o) => o.setName('reason').setDescription('Optional').setMaxLength(200)))
    .addSubcommand((s) => s.setName('role').setDescription('Give a Discord role for a set time')
      .addUserOption((o) => o.setName('member').setDescription('Who').setRequired(true))
      .addRoleOption((o) => o.setName('role').setDescription('Which role').setRequired(true))
      .addStringOption((o) => o.setName('length').setDescription('How long: 12h, 7d, 2w…').setRequired(true).setMaxLength(12)))
    .addSubcommand((s) => s.setName('list').setDescription('Temporary ranks and roles that are running'))
    .addSubcommand((s) => s.setName('end').setDescription('End a temporary rank now')
      .addStringOption((o) => o.setName('which').setDescription('Which one').setRequired(true).setAutocomplete(true))),

  async autocomplete(interaction, ctx) {
    const focused = interaction.options.getFocused(true);
    if (focused.name === 'rank') {
      const roles = await (ctx.rootCtx || ctx).roblox.getRoles().catch(() => []);
      const q = String(focused.value || '').toLowerCase();
      return interaction.respond(roles.filter((r) => r.rank > 0 && r.rank < 255 && r.name.toLowerCase().includes(q)).slice(0, 25).map((r) => ({ name: `${r.name} (${r.rank})`, value: String(r.rank) })));
    }
    const list = ms(ctx).tempRanks.filter((t) => !t.done);
    if (!list.length) return interaction.respond([{ name: 'ℹ️ No temporary ranks running', value: 'none' }]);
    return interaction.respond(list.slice(0, 25).map((t) => ({ name: `${t.name}: ${t.rankName}`.slice(0, 100), value: t.id })));
  },

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (sub === 'rank') {
      const t = await guard.tempRank(ctx, { user: interaction.options.getString('user', true), rank: interaction.options.getString('rank', true), lengthMs: guard.parseLength(interaction.options.getString('length', true)), by: interaction.user.tag, reason: interaction.options.getString('reason') });
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Temporary rank given', `**${t.name}** is **${t.rankName}** until <t:${Math.floor(t.until / 1000)}:f> (<t:${Math.floor(t.until / 1000)}:R>), then goes back to ${t.prevName}.`)] });
    }
    if (sub === 'role') {
      const member = interaction.options.getMember('member');
      const role = interaction.options.getRole('role', true);
      if (role.managed || role.id === interaction.guildId) throw new UserError("That role can't be given.");
      if (!member || !member.roles) throw new UserError('Pick someone in this server.');
      const me = interaction.guild && interaction.guild.members && interaction.guild.members.me;
      if (me && me.roles && me.roles.highest && role.position >= me.roles.highest.position) throw new UserError(`Move the bot's role above ${role.name} in Server Settings > Roles first.`);
      // Staff can only hand out roles below their own top role (unless they're an admin), so nobody can give themselves more power
      const mine = interaction.member && interaction.member.roles && interaction.member.roles.highest;
      const isAdmin = interaction.memberPermissions && interaction.memberPermissions.has && interaction.memberPermissions.has('Administrator');
      if (!isAdmin && interaction.guild && interaction.guild.ownerId !== interaction.user.id && mine && role.position >= mine.position) throw new UserError(`You can only give roles below your own top role, and ${role.name} isn't.`);
      const t = await guard.tempRole(ctx, { member, roleId: role.id, lengthMs: guard.parseLength(interaction.options.getString('length', true)), by: interaction.user.tag });
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Temporary role given', `<@${member.id}> has **${role.name}** until <t:${Math.floor(t.until / 1000)}:f>.`)] });
    }
    if (sub === 'list') {
      const ranks = ms(ctx).tempRanks.filter((t) => !t.done).map((t) => `• **${t.name}**: ${t.rankName} until <t:${Math.floor(t.until / 1000)}:f>`);
      const roles = ms(ctx).tempRoles.filter((t) => !t.done && t.guildId === interaction.guildId).map((t) => `• <@${t.userId}>: <@&${t.roleId}> until <t:${Math.floor(t.until / 1000)}:f>`);
      return interaction.editReply({ embeds: [embed(COLORS.info, 'Temporary ranks and roles', [...ranks, ...roles].join('\n') || 'None running.')], allowedMentions: { parse: [] } });
    }
    const id = interaction.options.getString('which', true);
    const ended = await guard.endTempRanks(ctx, interaction.client, Date.now(), id);
    if (!ended.length) throw new UserError('Pick one from the list.');
    return interaction.editReply({ embeds: [embed(COLORS.ok, 'Temporary rank ended', `${ended[0].name}: ${ended[0].result}.`)] });
  },
};
