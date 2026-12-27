'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { syncMember } = require('../../addons/roleSync');

module.exports = {
  access: 'everyone',
  addon: 'rolesync',
  data: new SlashCommandBuilder()
    .setName('update')
    .setDescription('Update your Discord roles (and nickname) to match your Roblox group rank')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!ctx.links.get(interaction.user.id)) throw new UserError('Link your Roblox account first: type `/verify` with your Roblox username.');
    const r = await syncMember(ctx, interaction.guild, interaction.user.id);
    // v50.1: Discord didn't answer when looking the member up (so nothing was checked)
    if (r.rankName === null) throw new UserError("Discord didn't answer when the bot looked you up, so your roles weren't checked. Try again in a minute.");
    const lines = [`Roblox rank: **${r.rankName}**`];
    if (r.added.length) lines.push(`Added: ${r.added.join(', ')}`);
    if (r.removed.length) lines.push(`Removed: ${r.removed.join(', ')}`);
    if (r.nickname) lines.push(`Nickname: ${r.nickname}`);
    if (!r.added.length && !r.removed.length && !r.nickname) lines.push('Your roles were already up to date.');
    if (r.problems.length) lines.push(`⚠️ ${r.problems.join('; ')}. Tell an admin.`);
    await interaction.editReply({ embeds: [embed(r.problems.length ? COLORS.warn : COLORS.ok, 'Roles updated', lines.join('\n'))] });
  },
};
