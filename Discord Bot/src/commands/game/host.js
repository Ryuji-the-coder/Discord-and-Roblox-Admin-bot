'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { COLORS, embed, safeText, sendLog } = require('../../util');
const { SESSION_TYPES, STARTS_IN, hostSession } = require('../../hosting');

module.exports = {
  access: 'host', // HOST_ROLE_IDS, or the ranking and mod roles if that's empty
  data: new SlashCommandBuilder()
    .setName('host')
    .setDescription('Host a shift or a training session: announces it in the game and the announcements channel')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('type').setDescription('What are you hosting?').setRequired(true).addChoices(...Object.entries(SESSION_TYPES).map(([value, t]) => ({ name: t.label, value }))))
    .addIntegerOption((o) => o.setName('starts_in').setDescription('When it starts (default: now)').addChoices(...STARTS_IN.map((m) => ({ name: m ? `In ${m} minutes` : 'Now', value: m }))))
    .addStringOption((o) => o.setName('note').setDescription('Anything to add, e.g. "Trainees only"').setMaxLength(150))
    .addStringOption((o) => o.setName('host').setDescription("Someone else's Roblox username, if you're announcing for them").setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const type = interaction.options.getString('type', true);
    const startsIn = interaction.options.getInteger('starts_in') ?? 0;
    const note = interaction.options.getString('note') || '';
    const other = interaction.options.getString('host');

    // The host: the Roblox account given, or yours from /verify (both show an avatar), or your Discord name.
    let host;
    if (other) {
      const u = await findUser(ctx, other);
      host = { id: u.id, name: u.name, displayName: u.displayName };
    } else {
      const link = ctx.links ? ctx.links.get(interaction.user.id) : null;
      host = link && link.robloxId ? { id: link.robloxId, name: link.name } : interaction.member.displayName || interaction.user.username;
    }

    const r = await hostSession(ctx, interaction.client, { type, host, startsIn, note, by: interaction.user.tag, source: 'discord' });
    const hostName = r.host.name;

    const lines = [];
    if (r.game === 'sent') lines.push('✅ Announced in the game.');
    else if (r.game === 'off') lines.push('➖ Not announced in the game (game features are off: no ROBLOX_API_KEY).');
    if (r.discord) lines.push(`✅ Posted in #${r.discord.channel}${r.discord.url ? ` · [open it](${r.discord.url})` : ''}.`);
    for (const p of r.problems) lines.push(`⚠️ ${p}`);
    const linked = other || (ctx.links && ctx.links.get(interaction.user.id)) ? '' : '\nTip: use `/verify` so announcements show your Roblox username.';
    await interaction.editReply({ embeds: [embed(COLORS.ok, `${r.label} announced`, `Host: **${safeText(hostName, 40)}**\n${lines.join('\n')}${linked}`)] });
    await sendLog(ctx, interaction, {
      action: `Session hosted: ${r.label.toLowerCase()}`,
      target: hostName,
      details: `${startsIn ? `Starts in ${startsIn} minutes` : 'Starting now'}${note ? ` · ${safeText(note, 150)}` : ''}`,
      color: COLORS.info,
    });
  },
};
