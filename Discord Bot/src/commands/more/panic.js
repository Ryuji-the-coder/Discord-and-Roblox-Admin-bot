'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { guard, ms } = require('../../more');

module.exports = {
  access: 'everyone', // checked below: only the owner
  data: new SlashCommandBuilder()
    .setName('panic')
    .setDescription('Owner only: pause all ranking, bans and staff logins at once')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('on').setDescription('Press the panic button').addStringOption((o) => o.setName('reason').setDescription('Optional').setMaxLength(200)))
    .addSubcommand((s) => s.setName('off').setDescription('Turn the panic button off'))
    .addSubcommand((s) => s.setName('status').setDescription('Is the panic button on?')),

  async execute(interaction, ctx) {
    const root = ctx.rootCtx || ctx;
    const owner = typeof root.ownerDiscordId === 'function' ? root.ownerDiscordId() : null;
    if (!owner) throw new UserError("The bot doesn't know who the owner is on Discord yet. Link the owner login to your Roblox account (My account), and use /verify.");
    if (interaction.user.id !== owner) throw new UserError('Only the owner can use the panic button.');
    const sub = interaction.options.getSubcommand();
    const p = ms(ctx).panic;
    if (sub === 'status') return interaction.reply({ embeds: [embed(p.on ? COLORS.danger : COLORS.ok, 'Panic button', p.on ? `🚨 On since <t:${Math.floor(p.at / 1000)}:R> (by ${p.by}).` : '✅ Off.')], flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await guard.setPanic(ctx, interaction.client, sub === 'on', { by: interaction.user.tag, reason: interaction.options.getString('reason') || '' });
    return interaction.editReply({ embeds: [embed(sub === 'on' ? COLORS.danger : COLORS.ok, sub === 'on' ? '🚨 Panic button on' : '✅ Panic button off', sub === 'on' ? 'Everything risky is paused, and every staff login except yours is logged out. Type `/panic off` when it\'s safe.' : 'Everything works normally again.')] });
  },
};
