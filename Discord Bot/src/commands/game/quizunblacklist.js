'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record, requireGame } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { blacklistStore, syncBlacklist, describeResults } = require('../../quizcentre');
const { COLORS, embed, robloxName } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('quizunblacklist')
    .setDescription('Quiz Centre: let a blacklisted Roblox user take the Trainee quiz again')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const user = await findUser(ctx, interaction.options.getString('user', true));
    const store = blacklistStore(ctx);
    if (!store.has(user.id)) throw new UserError(`${robloxName(user)} isn't blacklisted from the quiz.`);

    store.remove(user.id);
    const results = await syncBlacklist(ctx);
    const allOk = results.length > 0 && results.every((r) => r.ok);

    const reply = embed(
      allOk ? COLORS.ok : COLORS.warn,
      allOk ? 'Removed from the quiz blacklist' : 'Removed, but some games were not updated',
      `${robloxName(user)}\nID ${user.id}\nThey can take the Trainee quiz again (any normal retry wait still applies).`,
    )
      .addFields({ name: 'Games', value: describeResults(results) })
      .setFooter({ text: `By ${interaction.user.tag}` });

    await interaction.editReply({ embeds: [reply] });
    await record(ctx, interaction, user, {
      scope: 'Quiz Centre',
      action: 'Removed from the quiz blacklist',
      details: `${results.filter((r) => r.ok).length}/${results.length} games updated`,
      color: COLORS.ok,
    });
  },
};
