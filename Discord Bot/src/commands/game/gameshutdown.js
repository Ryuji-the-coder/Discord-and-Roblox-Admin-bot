'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { requireGame } = require('../../robloxActions');
const { COLORS, NO_REASON, confirm, embed, safeText, sendLog } = require('../../util');
const { SHUTDOWN_PRESETS, COUNTDOWNS, DEFAULT_COUNTDOWN } = require('../../shutdownPresets');

module.exports = {
  access: 'admin', // Discord server Administrators only
  data: new SlashCommandBuilder()
    .setName('gameshutdown')
    .setDescription('Roblox game: restart every server, with a message and a countdown for players')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('message').setDescription('What players see before the server closes').addChoices(...SHUTDOWN_PRESETS.map((p) => ({ name: p.label, value: p.key }))))
    .addStringOption((o) => o.setName('custom_message').setDescription('Or write your own message instead (filtered by Roblox)').setMaxLength(200))
    .addIntegerOption((o) => o.setName('countdown').setDescription(`Seconds before the servers close (default ${DEFAULT_COUNTDOWN})`).addChoices(...COUNTDOWNS.map((n) => ({ name: `${n} seconds`, value: n }))))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const reason = interaction.options.getString('reason') || NO_REASON;
    const custom = (interaction.options.getString('custom_message') || '').trim();
    const preset = SHUTDOWN_PRESETS.find((p) => p.key === interaction.options.getString('message')) || SHUTDOWN_PRESETS.find((p) => p.key === 'restart');
    const text = custom || preset.text;
    const seconds = interaction.options.getInteger('countdown') ?? DEFAULT_COUNTDOWN;

    const prompt = embed(
      COLORS.danger,
      'Restart every server?',
      `Every player sees the message below with a ${seconds}-second countdown. Then every server closes and they can rejoin fresh servers. Use this after publishing an update, or in an emergency.`,
    ).addFields({ name: 'Players will see', value: safeText(text, 300) }, { name: 'Reason', value: safeText(reason, 300) });
    if (!(await confirm(interaction, { embed: prompt, confirmLabel: 'Restart all servers' }))) return;

    await ctx.cloud.publish({ action: 'shutdown', text, preset: !custom, seconds });

    const result = embed(COLORS.danger, 'Restart sent to the game', `Players are seeing the message now. Every server closes in ${seconds} seconds, then they can rejoin.`)
      .addFields({ name: 'Players will see', value: safeText(text, 300) }, { name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag} · needs the GameModeration script in the game` });
    await interaction.editReply({ embeds: [result], components: [] });
    await sendLog(ctx, interaction, { action: 'Roblox game: all servers restarted', target: 'Every server', details: `${seconds}-second countdown · "${text}"`, reason, color: COLORS.danger });
  },
};
