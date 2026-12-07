'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed, hasAccess, sendLog } = require('../../util');

module.exports = {
  access: 'everyone', // anyone can unlink themselves; only mods can unlink someone else
  data: new SlashCommandBuilder()
    .setName('unverify')
    .setDescription('Unlink a Discord account from its Roblox account')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('member').setDescription('Mods only: unlink someone else (leave empty to unlink yourself)')),

  async execute(interaction, ctx) {
    const picked = interaction.options.getUser('member');
    const target = picked || interaction.user;
    const self = target.id === interaction.user.id;

    if (!self && !hasAccess(interaction, ctx.config.groupModRoleIds)) {
      return interaction.reply({ content: 'Only moderators can unlink someone else. To unlink yourself, run /unverify without picking anyone.', flags: MessageFlags.Ephemeral });
    }

    const link = ctx.links.get(target.id);
    if (!link) {
      return interaction.reply({ content: self ? "Your Discord account isn't linked to a Roblox account." : `<@${target.id}> isn't linked to a Roblox account.`, flags: MessageFlags.Ephemeral });
    }
    ctx.links.remove(target.id);

    await interaction.reply({
      embeds: [embed(COLORS.ok, 'Unlinked', `${self ? 'Your Discord account' : `<@${target.id}>`} is no longer linked to Roblox account **@${link.name}** (ID ${link.robloxId}).`)],
      flags: MessageFlags.Ephemeral,
    });
    await sendLog(ctx, interaction, { action: 'Accounts unlinked', target: `<@${target.id}>`, details: `Was linked to @${link.name} (ID ${link.robloxId})`, color: COLORS.neutral });
  },
};
