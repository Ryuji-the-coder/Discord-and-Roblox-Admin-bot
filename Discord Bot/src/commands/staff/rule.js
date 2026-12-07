'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { community, C } = require('../../staffplus');

module.exports = {
  access: 'host',
  addon: 'knowledge',
  data: new SlashCommandBuilder()
    .setName('rule')
    .setDescription('Look up a cafe rule')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('find').setDescription('A rule number or a word, or leave empty for all').setMaxLength(60).setAutocomplete(true))
    .addBooleanOption((o) => o.setName('show').setDescription('Show it to everyone in this channel')),

  async autocomplete(interaction, ctx) {
    const found = community.findRules(ctx, interaction.options.getFocused());
    return interaction.respond(found.slice(0, 25).map((r) => ({ name: `${r.n}. ${r.text}`.slice(0, 100), value: String(r.n) })));
  },

  async execute(interaction, ctx) {
    const found = community.findRules(ctx, interaction.options.getString('find'));
    const all = C.sp(ctx).rules.length;
    const text = !all ? 'No rules have been added yet. Managers can add them on the Staff hub.' : found.length ? found.map((r) => `**${r.n}.** ${C.esc(r.text)}`).join('\n').slice(0, 4000) : 'No rule matches that.';
    return interaction.reply({ embeds: [embed(COLORS.info, found.length === 1 ? `Rule ${found[0].n}` : '📖 Cafe rules', text)], flags: interaction.options.getBoolean('show') ? undefined : MessageFlags.Ephemeral });
  },
};
