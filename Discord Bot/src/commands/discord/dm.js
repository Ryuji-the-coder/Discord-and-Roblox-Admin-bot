'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed, sendLog } = require('../../util');
const { modName, serverName, sendDm } = require('../../notify');

module.exports = {
  access: 'groupmod', // the mod roles in settings.txt (GROUP_MOD_ROLE_IDS) and server Administrators
  data: new SlashCommandBuilder()
    .setName('dm')
    .setDescription('Discord: send a member a direct message from the staff team, through the bot')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('member').setDescription('Who to message').setRequired(true))
    .addStringOption((o) => o.setName('message').setDescription('What to say (type \\n for a new line)').setRequired(true).setMaxLength(1500)),

  async execute(interaction, ctx) {
    const member = interaction.options.getMember('member');
    const text = interaction.options.getString('message', true).replace(/\\n/g, '\n').trim();

    let problem = null;
    if (!member) problem = "That user isn't in this server, so the bot can't message them.";
    else if (member.user.bot) problem = "Bots can't be sent direct messages.";
    else if (!text) problem = 'The message is empty.';
    if (problem) return interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const delivered = await sendDm(member, {
      title: `Message from the ${serverName(interaction)} staff team`,
      description: text,
      color: COLORS.info,
      timestamp: false,
    });

    if (!delivered) {
      await interaction.editReply({ content: `The message could not be delivered to <@${member.id}>. They have direct messages from this server switched off.` });
      return;
    }

    await interaction.editReply({ embeds: [embed(COLORS.ok, 'Direct message sent', `To <@${member.id}>, from **${modName(interaction)}**:\n\n${text.slice(0, 3500)}`)] });
    await sendLog(ctx, interaction, {
      action: 'Discord: direct message sent',
      target: `<@${member.id}>\nID ${member.id}`,
      details: text.slice(0, 1000),
      color: COLORS.info,
    });
  },
};
