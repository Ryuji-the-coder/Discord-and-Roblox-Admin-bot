'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { C } = require('../../staffplus');

module.exports = {
  access: 'host',
  addon: 'modtools',
  data: new SlashCommandBuilder()
    .setName('reply')
    .setDescription('Post one of the saved replies (for tickets)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('name').setDescription('Which saved reply').setRequired(true).setAutocomplete(true))
    .addUserOption((o) => o.setName('to').setDescription('Mention someone with it')),

  async autocomplete(interaction, ctx) {
    const q = String(interaction.options.getFocused() || '').toLowerCase();
    const list = C.sp(ctx).replies.filter((r) => r.name.toLowerCase().includes(q));
    if (!C.sp(ctx).replies.length) return interaction.respond([{ name: 'ℹ️ No saved replies yet. Add them on the Staff hub.', value: 'none' }]);
    return interaction.respond(list.slice(0, 25).map((r) => ({ name: r.name, value: r.id })));
  },

  async execute(interaction, ctx) {
    const id = interaction.options.getString('name', true);
    const r = C.sp(ctx).replies.find((x) => x.id === id || x.name.toLowerCase() === id.toLowerCase());
    if (!r) throw new UserError('Pick one of the saved replies from the list.');
    const to = interaction.options.getUser('to');
    const text = r.text.replace(/\{name\}/gi, to ? `<@${to.id}>` : 'there').replace(/\{staff\}/gi, interaction.member.displayName);
    await interaction.reply({ content: to ? `<@${to.id}>` : undefined, embeds: [embed(COLORS.info, null, text).setTitle(null).setFooter({ text: interaction.member.displayName })], allowedMentions: { users: to ? [to.id] : [], parse: [] } });
    return undefined;
  },
};
