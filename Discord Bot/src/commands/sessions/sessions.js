'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { SESSION_TYPES } = require('../../hosting');
const { ROLES, REPEATS } = require('../../sessions');
const { store } = require('./_shared');
const { since } = require('../../liveServers');

module.exports = {
  access: 'host',
  data: new SlashCommandBuilder()
    .setName('sessions')
    .setDescription('Booked shifts and training sessions, and who has claimed each spot')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('type').setDescription('Only shifts or only training (default: both)').addChoices(...Object.entries(SESSION_TYPES).map(([value, t]) => ({ name: t.label, value })))),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const type = interaction.options.getString('type');
    const st = store(ctx);
    const all = st.upcoming().filter((s) => !type || s.type === type);
    const slots = all.slice(0, 15);
    const name = (p) => (p ? (p.id ? `[${escapeMarkdown(p.name)}](https://www.roblox.com/users/${p.id}/profile)` : escapeMarkdown(p.name)) : '**open**');
    // Sessions going on right now, and for how long
    const running = (ctx.sessionLog ? ctx.sessionLog.running() : []).filter((x) => !type || x.type === type);
    const now = Date.now();
    const runningText = running.map((x) => {
      const start = x.startsAt || x.at;
      const t = Math.floor(start / 1000);
      const team = [x.cohost ? `co-host ${name(x.cohost)}` : null, x.helpers && x.helpers.length ? `helpers ${x.helpers.map(name).join(', ')}` : null].filter(Boolean).join(' · ');
      return `🟢 **${SESSION_TYPES[x.type].label}** · host ${name(x.host)}${team ? ` · ${team}` : ''}\n${start > now ? `Starts <t:${t}:R>` : `Started <t:${t}:t> · going for **${since(start, now)}**`}`;
    });
    if (!slots.length && !runningText.length) {
      await interaction.editReply({ embeds: [embed(COLORS.info, 'Booked sessions', 'Nothing is running or booked yet.')] });
      return;
    }
    const lines = slots.map((s) => {
      const t = Math.floor(s.at / 1000);
      const team = [`${ROLES.host}: ${name(s.host)}`, `${ROLES.cohost}: ${name(s.cohost)}`];
      if (s.helperSpots) team.push(`Helpers (${s.helpers.length}/${s.helperSpots}): ${s.helpers.length ? s.helpers.map(name).join(', ') : '**open**'}`);
      const rule = st.ruleOf(s);
      return `**${SESSION_TYPES[s.type].label}** · <t:${t}:F> (<t:${t}:R>)${rule ? ` · ${REPEATS[rule.every].label.toLowerCase()}` : ''}\n${team.join(' · ')}${s.note ? `\n_${escapeMarkdown(s.note)}_` : ''}`;
    });
    const head = runningText.length ? `__Running now__\n${runningText.join('\n')}\n\n${lines.length ? '__Booked__\n' : ''}` : '';
    const reply = embed(COLORS.info, all.length > slots.length ? `Booked sessions: the next ${slots.length} of ${all.length}` : `Booked sessions: ${slots.length}`, `${head}${lines.join('\n\n')}`.slice(0, 4000));
    reply.setFooter({ text: 'Claim a spot with /claim · give it up with /unclaim · reminders go out 20 minutes before' });
    await interaction.editReply({ embeds: [reply] });
  },
};
