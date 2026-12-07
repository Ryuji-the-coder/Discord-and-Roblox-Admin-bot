'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { UserError } = require('../../errors');
const { support } = require('../../plus');

module.exports = {
  access: 'everyone',
  addon: 'bugs',
  data: new SlashCommandBuilder()
    .setName('bug')
    .setDescription('Report a bug in the game')
    .setContexts(InteractionContextType.Guild)
    .addAttachmentOption((o) => o.setName('screenshot').setDescription('A screenshot or short video (optional)')),

  async execute(interaction, ctx) {
    if (!ctx.addons.enabled('bugs')) throw new UserError('Bug reports are closed right now.');
    const file = interaction.options.getAttachment('screenshot');
    if (file) support.pendingFiles.set(interaction.user.id, file.url);
    else support.pendingFiles.delete(interaction.user.id);
    return interaction.showModal(support.bugModal());
  },
};
