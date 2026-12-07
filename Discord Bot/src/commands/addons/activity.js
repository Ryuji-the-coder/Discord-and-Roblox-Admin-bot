'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { COLORS, embed, robloxName } = require('../../util');
const { weeklyReport } = require('../../addons/attendance');
const { buildQuotaReport } = require('../../addons/highlights');

module.exports = {
  access: 'host',
  addon: 'attendance',
  data: new SlashCommandBuilder()
    .setName('activity')
    .setDescription('Staff activity this week: sessions attended or hosted, and who met the quota')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('One staff member: Roblox username (or user ID)').setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const who = interaction.options.getString('user');
    if (!who) {
      await interaction.editReply({ embeds: [await buildQuotaReport(ctx)] });
      return;
    }
    const user = await findUser(ctx, who);
    const r = await weeklyReport(ctx);
    const row = r.rows.find((x) => x.id === user.id);
    const sessions = (ctx.sessionLog ? ctx.sessionLog.items : []).filter((x) => x.at >= r.since && ((x.attendance && x.attendance[user.id]) || (x.host && Number(x.host.id) === user.id)));
    const lines = sessions.slice(-10).reverse().map((x) => {
      const a = x.attendance && x.attendance[user.id];
      const hosted = x.host && Number(x.host.id) === user.id;
      return `• <t:${Math.floor((x.startsAt || x.at) / 1000)}:f> ${x.type === 'training' ? 'Training' : 'Shift'}${hosted ? ' (host)' : ''}${a ? ` · ${Math.round(a.minutes)} min in game` : ''}`;
    });
    const status = row ? { met: '✅ Met the quota', short: '⚠️ Short of the quota', leave: '🌴 On leave', none: 'No quota set' }[row.status] : 'Not counted as staff (check the staff ranks in the attendance add-on)';
    const text = `${status}${row ? `\nSessions: **${row.sessions}**${r.quota ? `/${r.quota}` : ''} · hosted ${row.hosted} · ${row.minutes} minutes in game` : ''}\n\n${lines.length ? lines.join('\n') : 'No sessions in the last 7 days.'}`;
    await interaction.editReply({ embeds: [embed(row && row.status === 'short' ? COLORS.warn : COLORS.info, `Last 7 days: ${escapeMarkdown(robloxName(user))}`, text)] });
  },
};
