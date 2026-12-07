'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record, requireGame } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { blacklistStore, syncBlacklist, describeResults } = require('../../quizcentre');
const { COLORS, embed, robloxName } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('quizblacklist')
    .setDescription('Quiz Centre: stop a Roblox user from taking the Trainee quiz')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Private staff note (players never see it)').setMaxLength(200)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const user = await findUser(ctx, interaction.options.getString('user', true));
    const reason = (interaction.options.getString('reason') || '').trim();
    const store = blacklistStore(ctx);
    if (store.has(user.id)) throw new UserError(`${robloxName(user)} is already blacklisted from the quiz. Remove them with /quizunblacklist.`);

    store.add(user.id, { name: user.name, reason, by: interaction.user.tag });
    const results = await syncBlacklist(ctx);
    const allOk = results.length > 0 && results.every((r) => r.ok);

    const reply = embed(
      allOk ? COLORS.ok : COLORS.warn,
      allOk ? 'Blacklisted from the quiz' : 'Blacklisted, but some games were not updated',
      `${robloxName(user)}\nID ${user.id}\nThey can't take the Trainee quiz. If they're in the Quiz Centre right now, they're removed within a few seconds.`,
    ).addFields({ name: 'Games', value: describeResults(results) });
    if (reason) reply.addFields({ name: 'Reason (staff only)', value: reason });
    reply.setFooter({ text: `By ${interaction.user.tag} · undo with /quizunblacklist` });

    await interaction.editReply({ embeds: [reply] });
    await record(ctx, interaction, user, {
      scope: 'Quiz Centre',
      action: 'Blacklisted from the quiz',
      details: reason || `${results.filter((r) => r.ok).length}/${results.length} games updated`,
      color: COLORS.warn,
    });
  },
};
