'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { people, C } = require('../../staffplus');

module.exports = {
  access: 'host',
  addon: 'kudos',
  data: new SlashCommandBuilder()
    .setName('kudos')
    .setDescription('Thank another staff member')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('give').setDescription('Give kudos')
      .addUserOption((o) => o.setName('who').setDescription('Who to thank').setRequired(true))
      .addStringOption((o) => o.setName('for').setDescription('What for, e.g. "covered my shift"').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('board').setDescription('Who got the most kudos this week')),

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'board') {
      const board = people.kudosBoard(ctx, 7);
      return interaction.reply({ embeds: [embed(COLORS.info, '💙 Kudos this week', board.length ? board.map((b, i) => `**${i + 1}.** <@${b.discordId}>: ${b.count}`).join('\n') : 'No kudos yet this week. Be the first with `/kudos give`!')], allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }
    const who = interaction.options.getUser('who', true);
    if (who.bot) throw new UserError("Bots don't need thanks, but it's sweet of you.");
    const member = interaction.options.getMember('who');
    const item = people.giveKudos(ctx, { from: interaction.user.id, fromName: interaction.member.displayName, to: who.id, toName: member ? member.displayName : who.username, reason: interaction.options.getString('for', true) });
    const total = people.kudosFor(ctx, item.toRoblox, who.id, 0).length;
    const e = embed(COLORS.ok, '💙 Kudos!', `<@${interaction.user.id}> thanked <@${who.id}>\n> ${C.esc(item.reason)}`).setFooter({ text: `${total} kudos in total` });
    const channelId = ctx.addons.settings('kudos').channelId;
    if (channelId && channelId !== interaction.channelId) {
      const posted = await C.post(interaction.client, channelId, { embeds: [e], allowedMentions: { users: [who.id], parse: [] } });
      return interaction.reply({ content: posted ? 'Kudos sent! 💙' : 'Kudos saved, but the kudos channel could not be found.', flags: MessageFlags.Ephemeral });
    }
    return interaction.reply({ embeds: [e], allowedMentions: { users: [who.id], parse: [] } });
  },
};
