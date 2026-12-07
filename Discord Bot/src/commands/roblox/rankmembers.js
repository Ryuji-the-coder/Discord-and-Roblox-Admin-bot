'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { UserError } = require('../../errors');
const { findRole, ladder } = require('../../ranks');
const { COLORS, embed, safeText } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('rankmembers')
    .setDescription('Roblox group: list who holds a rank')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('rank').setDescription('Pick a rank from the list').setRequired(true).setAutocomplete(true).setMaxLength(100)),

  async autocomplete(interaction, ctx) {
    const typed = interaction.options.getFocused().toLowerCase();
    const roles = await ctx.roblox.getRoles();
    const choices = ladder(roles)
      .filter((r) => !typed || r.name.toLowerCase().includes(typed) || String(r.rank) === typed)
      .slice(0, 25)
      .map((r) => ({ name: `${r.name} (rank ${r.rank})`.slice(0, 100), value: `id:${r.id}` }));
    await interaction.respond(choices);
  },

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const query = interaction.options.getString('rank', true);
    const role = findRole(await ctx.roblox.getRoles(), query);
    if (!role) throw new UserError(`I couldn't match "${safeText(query, 40)}" to a rank. Pick one from the list that appears as you type.`);

    const { members, more } = await ctx.roblox.listRoleMembers(role.id);
    const names = members.map((m) => `@${escapeMarkdown(String(m.username))}`);
    const body = names.length ? names.join(', ').slice(0, 4000) : 'Nobody holds this rank.';
    const total = typeof role.memberCount === 'number' ? role.memberCount : members.length;

    const result = embed(COLORS.info, `${String(role.name).slice(0, 200)} (rank ${role.rank}): ${total} member${total === 1 ? '' : 's'}`, body);
    if (more) result.setFooter({ text: `Showing the ${members.length} most recent` });
    await interaction.editReply({ embeds: [result] });
  },
};
