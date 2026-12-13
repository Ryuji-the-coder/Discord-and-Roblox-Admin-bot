'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { ourServerIds, rootOf, mainId } = require('../../servers');

/** /servers (v45): which Discord servers the bot works in, and who can use it in this one. */
module.exports = {
  access: 'host',
  data: new SlashCommandBuilder()
    .setName('servers')
    .setDescription('Bot: the Discord servers it works in, and which roles can use it in this one')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    const root = rootOf(ctx);
    const main = mainId(root);
    const here = String(interaction.guildId);
    const name = (id) => {
      const g = interaction.client.guilds.cache.get(id);
      return g ? g.name : (root.servers && root.servers.get(id).name) || `Server ${id}`;
    };
    const members = (id) => {
      const g = interaction.client.guilds.cache.get(id);
      return g && g.memberCount ? ` · ${g.memberCount} members` : '';
    };
    const list = ourServerIds(root).map((id) => `${id === here ? '👉 ' : '• '}**${name(id)}**${id === main ? ' (main)' : ''}${members(id)}${id === here ? ' ← you are here' : ''}`);
    const c = ctx.config;
    const roles = (ids) => (ids && ids.length ? ids.map((id) => `<@&${id}>`).join(' ') : '*None set*');
    const channel = (id) => (id ? `<#${id}>` : '*None set*');
    const noRoles = !(c.groupModRoleIds || []).length && !(c.rankingRoleIds || []).length && !(c.hostRoleIds || []).length;
    const fields = [
      { name: 'Moderator roles', value: roles(c.groupModRoleIds), inline: false },
      { name: 'Ranking roles', value: roles(c.rankingRoleIds), inline: false },
      { name: 'Host roles', value: c.hostRoleIds && c.hostRoleIds.length ? roles(c.hostRoleIds) : '*Same as the two above*', inline: false },
      { name: 'Log channel', value: here !== main && !(root.servers && root.servers.get(here).logChannelId) ? `${channel(c.logChannelId)} (the main server's)` : channel(c.logChannelId), inline: true },
      { name: 'Announcement channel', value: channel(c.announcementChannelId), inline: true },
    ];
    const notes = [
      'Each server has its own roles, channels and add-ons. Slash commands work in every server listed.',
      'Shared by all servers: the Roblox group, games, points, shifts and training.',
      'Discord bans, kicks and timeouts only happen in the server you use the command in.',
    ];
    if (noRoles) notes.unshift('⚠️ No roles are set for this server yet, so only people with Administrator can use the bot\'s staff commands here.');
    await interaction.reply({
      embeds: [embed(noRoles ? COLORS.warn : COLORS.info, `Servers the bot works in (${list.length})`, `${list.join('\n')}\n\n**In ${name(here)}:**`).addFields(fields).setFooter({ text: notes.join('\n') })],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },
};
