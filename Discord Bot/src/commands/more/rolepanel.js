'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { guard, ms } = require('../../more');

module.exports = {
  access: 'groupmod',
  addon: 'rolepanels',
  data: new SlashCommandBuilder()
    .setName('rolepanel')
    .setDescription('Post buttons members press to get roles')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('roles').setDescription('Mention the roles, e.g. @Game Updates @Events @Giveaways').setRequired(true).setMaxLength(500))
    .addStringOption((o) => o.setName('title').setDescription('e.g. Pick your pings').setMaxLength(100))
    .addStringOption((o) => o.setName('text').setDescription('A line under the title (optional)').setMaxLength(500)),

  async execute(interaction, ctx) {
    const ids = [...String(interaction.options.getString('roles', true)).matchAll(/<@&(\d{15,25})>/g)].map((m) => m[1]);
    if (!ids.length) throw new UserError('Mention the roles with @, e.g. @Game Updates.');
    const botMember = interaction.guild.members.me;
    const p = guard.makePanel(ctx, { guild: interaction.guild, title: interaction.options.getString('title') || 'Pick your roles', text: interaction.options.getString('text') || '', roleIds: ids, botMember });
    const msg = await interaction.channel.send(guard.panelMessage(p, interaction.guild)).catch(() => null);
    if (!msg) throw new UserError("The bot can't post in this channel.");
    p.channelId = msg.channelId;
    p.messageId = msg.id;
    ms(ctx).save();
    return interaction.reply({ embeds: [embed(COLORS.ok, 'Role buttons posted', 'Members can now press the buttons to get or remove those roles.')], flags: MessageFlags.Ephemeral });
  },
};
