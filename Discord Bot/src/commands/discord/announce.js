'use strict';

const { ChannelType, EmbedBuilder, SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { COLORS, embed, sendLog } = require('../../util');

module.exports = {
  access: 'groupmod', // the mod roles in settings.txt (GROUP_MOD_ROLE_IDS) and server Administrators
  data: new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Discord: post an announcement in the announcements channel, or any channel you pick')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('message').setDescription('The announcement (type \\n for a new line)').setRequired(true).setMaxLength(1800))
    .addChannelOption((o) =>
      o.setName('channel').setDescription('Where to post it (leave empty for the announcements channel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
    )
    .addStringOption((o) => o.setName('title').setDescription('Heading (leave empty for "Announcement")').setMaxLength(200))
    .addRoleOption((o) => o.setName('ping').setDescription('A role to ping with it (pick @everyone to ping everyone)')),

  async execute(interaction, ctx) {
    const text = interaction.options.getString('message', true).replace(/\\n/g, '\n').trim();
    const title = (interaction.options.getString('title') || 'Announcement').trim();
    const role = interaction.options.getRole('ping');
    let channel = interaction.options.getChannel('channel');

    if (!text) return interaction.reply({ content: 'The announcement is empty.', flags: MessageFlags.Ephemeral });

    if (!channel) {
      const defaultId = ctx.config.announcementChannelId;
      if (!defaultId) {
        return interaction.reply({
          content: 'Pick a channel in the **channel** option. To have a default, add your announcements channel ID after `ANNOUNCEMENT_CHANNEL_ID=` in settings.txt and restart the bot.',
          flags: MessageFlags.Ephemeral,
        });
      }
      channel = interaction.guild.channels.cache.get(defaultId) || (await interaction.guild.channels.fetch(defaultId).catch(() => null));
      if (!channel) {
        return interaction.reply({ content: "I can't find the channel set as ANNOUNCEMENT_CHANNEL_ID in settings.txt. Check the ID, or pick a channel in the **channel** option.", flags: MessageFlags.Ephemeral });
      }
    }
    if (typeof channel.send !== 'function') {
      return interaction.reply({ content: "Announcements can't be posted in that kind of channel. Pick a text or announcement channel.", flags: MessageFlags.Ephemeral });
    }

    const mine = channel.permissionsFor(interaction.guild.members.me);
    if (!mine || !mine.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      return interaction.reply({
        content: `I can't post in <#${channel.id}>. Give the bot's role **View Channel**, **Send Messages** and **Embed Links** in that channel.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // "Posted by" shows the mod's Roblox username if they've linked it with /verify.
    const link = ctx.links ? ctx.links.get(interaction.user.id) : null;
    const postedBy = link && link.name ? link.name : interaction.member.displayName || interaction.user.username;

    const announcement = new EmbedBuilder()
      .setColor(COLORS.info)
      .setTitle(title.slice(0, 250))
      .setDescription(text)
      .setFooter({ text: `Posted by ${postedBy}` })
      .setTimestamp();

    const payload = { embeds: [announcement] };
    let pingNote = '';
    if (role) {
      const everyone = role.id === interaction.guild.id;
      payload.content = everyone ? '@everyone' : `<@&${role.id}>`;
      payload.allowedMentions = everyone ? { parse: ['everyone'] } : { roles: [role.id] };
      const canPing = everyone ? mine.has(PermissionFlagsBits.MentionEveryone) : role.mentionable || mine.has(PermissionFlagsBits.MentionEveryone);
      pingNote = canPing
        ? `\nPinged ${everyone ? '@everyone' : `<@&${role.id}>`}.`
        : '\nThe ping will not notify anyone: give the bot\'s role the **Mention @everyone, @here and All Roles** permission.';
    }

    const message = await channel.send(payload);

    const linkNote = link && link.name ? '' : '\nTip: use `/verify` to link your Roblox account, so announcements say "Posted by" your Roblox username.';
    await interaction.editReply({ embeds: [embed(COLORS.ok, 'Announcement posted', `In <#${channel.id}>${message && message.url ? ` · [open it](${message.url})` : ''}${pingNote}${linkNote}`)] });
    await sendLog(ctx, interaction, {
      action: 'Discord: announcement posted',
      target: `<#${channel.id}>`,
      details: `**${title.slice(0, 100)}**\n${text.slice(0, 900)}`,
      color: COLORS.info,
    });
  },
};
