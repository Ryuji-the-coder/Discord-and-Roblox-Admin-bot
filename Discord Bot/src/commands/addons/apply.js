'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { UserError } = require('../../errors');
const { buildModal } = require('../../addons/applications');

module.exports = {
  access: 'everyone',
  addon: 'applications',
  data: new SlashCommandBuilder()
    .setName('apply')
    .setDescription('Apply to join the Dungeons Cafe staff team')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    const s = ctx.addons.settings('applications');
    if (!s.open) throw new UserError('Applications are closed right now. Keep an eye on the announcements!');
    ctx.applications.checkCanApply(interaction.user.id, s.cooldownDays);
    await interaction.showModal(buildModal(s));
  },
};
