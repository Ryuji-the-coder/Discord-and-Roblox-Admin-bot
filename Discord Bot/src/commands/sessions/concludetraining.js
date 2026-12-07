'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { COLORS, embed, safeText, sendLog } = require('../../util');
const { endSession } = require('../../sessions');

module.exports = {
  access: 'host',
  data: new SlashCommandBuilder()
    .setName('concludetraining')
    .setDescription('Conclude the training session: tells the game and the announcements channel it has finished')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('note').setDescription('Anything to add, e.g. "Next one is tomorrow at 7pm"').setMaxLength(150))
    .addStringOption((o) => o.setName('host').setDescription("The host's Roblox username, if it wasn't you").setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const note = interaction.options.getString('note') || '';
    const other = interaction.options.getString('host');
    let host;
    if (other) {
      const u = await findUser(ctx, other);
      host = { id: u.id, name: u.name };
    } else {
      const link = ctx.links ? ctx.links.get(interaction.user.id) : null;
      host = link && link.robloxId ? { id: link.robloxId, name: link.name } : interaction.member.displayName || interaction.user.username;
    }
    const r = await endSession(ctx, interaction.client, { type: 'training', host, by: interaction.user.tag, note });
    const lines = [];
    if (r.game === 'sent') lines.push('✅ Announced in the game.');
    else if (r.game === 'off') lines.push('➖ Not announced in the game (game features are off: no ROBLOX_API_KEY).');
    if (r.discord) lines.push(`✅ Posted in #${r.discord.channel}${r.discord.url ? ` · [open it](${r.discord.url})` : ''}.`);
    for (const p of r.problems) lines.push(`⚠️ ${p}`);
    const hostName = typeof host === 'object' ? host.name : host;
    await interaction.editReply({ embeds: [embed(COLORS.ok, `${r.label} concluded`, `Host: **${safeText(hostName, 40)}**${r.lasted ? ` · lasted ${r.lasted}` : ''}\n${lines.join('\n')}`)] });
    await sendLog(ctx, interaction, { action: `Session concluded: ${r.label.toLowerCase()}`, target: hostName, details: `${r.lasted ? `Lasted ${r.lasted}` : 'Length unknown'}${note ? ` · ${safeText(note, 150)}` : ''}`, color: COLORS.neutral });
  },
};
