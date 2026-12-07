'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { safety, C } = require('../../plus');

module.exports = {
  access: 'ranking',
  addon: 'cases',
  data: new SlashCommandBuilder()
    .setName('case')
    .setDescription('Look up a moderation case by number, or someone\'s cases')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('number').setDescription('The case number, e.g. 142').setMinValue(1))
    .addStringOption((o) => o.setName('user').setDescription('Or: a Roblox or Discord name to list their cases').setMaxLength(60)),

  async execute(interaction, ctx) {
    const n = interaction.options.getInteger('number');
    const who = interaction.options.getString('user');
    if (n) {
      const c = safety.getCase(ctx, n);
      if (!c) throw new UserError(`There is no case #${n}.`);
      return interaction.reply({ embeds: [safety.caseEmbed(c)], flags: MessageFlags.Ephemeral });
    }
    if (!who) throw new UserError('Give a case number, or a name to list their cases.');
    const list = safety.findCases(ctx, who);
    if (!list.length) throw new UserError(`No cases found for "${who}".`);
    const lines = list.map((c) => `**#${c.n}** <t:${Math.floor(c.at / 1000)}:d> ${C.esc(c.action)} · ${C.esc(c.target).slice(0, 60)}${c.reason ? ` · “${C.esc(c.reason).slice(0, 80)}”` : ''}`);
    return interaction.reply({ embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle(`Cases for "${who}" (newest first)`).setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: 'Use /case number:<n> for the full case.' })], flags: MessageFlags.Ephemeral });
  },
};
