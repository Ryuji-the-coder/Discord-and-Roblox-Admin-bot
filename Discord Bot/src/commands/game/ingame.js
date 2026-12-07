'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { findUser, requireGame } = require('../../robloxActions');
const { COLORS, embed, robloxName } = require('../../util');
const { liveServers, findInGame, since } = require('../../liveServers');

module.exports = {
  access: 'host',
  data: new SlashCommandBuilder()
    .setName('ingame')
    .setDescription('Who is in your games right now, server by server (or where one player is)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('player').setDescription('Find one player: Roblox username (or user ID)').setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const who = interaction.options.getString('player');
    if (who) {
      const user = await findUser(ctx, who);
      const where = await findInGame(ctx, user.id);
      const text = where
        ? `In **${escapeMarkdown(where.game)}**${where.private ? ' (a private server)' : ''} with ${where.players - 1} other player${where.players === 2 ? '' : 's'}${where.joined ? `, for ${since(where.joined)}` : ''}.\nServer ID: \`${where.jobId}\``
        : 'Not in any of your games right now (or the game they are in has not got the new GameModeration yet).';
      await interaction.editReply({ embeds: [embed(where ? COLORS.ok : COLORS.neutral, robloxName(user), text)] });
      return;
    }

    const live = await liveServers(ctx);
    const total = live.games.reduce((n, g) => n + g.servers.reduce((m, s) => m + s.players.length, 0), 0);
    const reply = embed(COLORS.info, `In game now: ${total} player${total === 1 ? '' : 's'}`, live.games.map((g) => {
      const players = g.servers.reduce((m, s) => m + s.players.length, 0);
      if (!g.reporting && !g.servers.length) return `**${escapeMarkdown(g.name)}**: not reporting yet. Put the new GameModeration in this game and publish.`;
      return `**${escapeMarkdown(g.name)}**: ${g.servers.length} server${g.servers.length === 1 ? '' : 's'}, ${players} player${players === 1 ? '' : 's'}`;
    }).join('\n'));
    let fields = 0;
    for (const g of live.games) {
      g.servers.forEach((s, i) => {
        if (fields >= 24) return;
        fields += 1;
        const names = s.players.map((p) => escapeMarkdown(p.name)).join(', ') || 'Nobody';
        reply.addFields({
          name: `${g.name} · server ${i + 1}${s.private ? ' (private)' : ''} · ${s.players.length}${s.max ? `/${s.max}` : ''}${s.started ? ` · up ${since(s.started)}` : ''}`.slice(0, 256),
          value: names.length > 1024 ? `${names.slice(0, 1000)}…` : names,
        });
      });
    }
    reply.setFooter({ text: 'Updated every 30 seconds by the game · find one player with /ingame player:' });
    await interaction.editReply({ embeds: [reply] });
  },
};
