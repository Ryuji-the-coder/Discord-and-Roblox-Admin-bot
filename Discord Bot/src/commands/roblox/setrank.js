'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { changeRank } = require('../../robloxActions');
const { ladder } = require('../../ranks');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('setrank')
    .setDescription('Roblox group: set a member to a specific rank')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) =>
      o.setName('rank').setDescription('Pick a rank from the list (or type its name or number)').setRequired(true).setAutocomplete(true).setMaxLength(100),
    )
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  /** Fills the rank list as the user types. Only shows ranks the bot is able to give. */
  async autocomplete(interaction, ctx) {
    const typed = interaction.options.getFocused().toLowerCase();
    const [roles, bot] = await Promise.all([ctx.roblox.getRoles(), ctx.roblox.getBotStanding()]);
    const guarded = ctx.config.protectedRanks;
    const choices = ladder(roles)
      .filter((r) => r.rank < bot.rank && !guarded.includes(r.rank))
      .filter((r) => !typed || r.name.toLowerCase().includes(typed) || String(r.rank) === typed)
      .slice(0, 25)
      .map((r) => ({ name: `${r.name} (rank ${r.rank})`.slice(0, 100), value: `id:${r.id}` }));
    await interaction.respond(choices);
  },

  async execute(interaction, ctx) {
    await interaction.deferReply();
    await changeRank(interaction, ctx, { mode: 'set', rankQuery: interaction.options.getString('rank', true) });
  },
};
