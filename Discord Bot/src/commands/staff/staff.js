'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const sp = require('../../staffplus');

const { people, C } = sp;
const NEEDS = { mynext: 'staffcare', stats: 'staffcare', onboarding: 'mentors', languages: 'directory', timezone: 'directory', availability: 'directory', oncall: 'directory', whospeaks: 'directory' };

module.exports = {
  access: 'host',
  addon: ['staffcare', 'directory', 'mentors'],
  data: new SlashCommandBuilder()
    .setName('staff')
    .setDescription('Your staff checklist, stats and details')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('mynext').setDescription('What you still need for your next rank'))
    .addSubcommand((s) => s.setName('stats').setDescription('Your own numbers: shifts, minutes, kudos and more'))
    .addSubcommand((s) => s.setName('onboarding').setDescription('Your first steps as new staff, and your mentor'))
    .addSubcommand((s) => s.setName('languages').setDescription('Languages you speak (helps with players who need them)')
      .addStringOption((o) => o.setName('languages').setDescription('e.g. English, Spanish, Polish').setRequired(true).setMaxLength(150)))
    .addSubcommand((s) => s.setName('timezone').setDescription('Your time zone')
      .addStringOption((o) => o.setName('zone').setDescription('e.g. Europe/London or America/New_York').setRequired(true).setMaxLength(50).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('availability').setDescription('When you are usually free to work (UK time)')
      .addStringOption((o) => o.setName('days').setDescription('e.g. Mon, Wed, Sat or weekends or every day').setRequired(true).setMaxLength(60))
      .addStringOption((o) => o.setName('from').setDescription('e.g. 18:00 or 6pm').setRequired(true).setMaxLength(8))
      .addStringOption((o) => o.setName('until').setDescription('e.g. 21:00 or 9pm').setRequired(true).setMaxLength(8))
      .addStringOption((o) => o.setName('note').setDescription('Anything else, e.g. "not during exams"').setMaxLength(100)))
    .addSubcommand((s) => s.setName('oncall').setDescription('Be pinged when the cafe needs extra help')
      .addBooleanOption((o) => o.setName('on').setDescription('On or off').setRequired(true)))
    .addSubcommand((s) => s.setName('whospeaks').setDescription('Find staff who speak a language')
      .addStringOption((o) => o.setName('language').setDescription('e.g. Spanish').setRequired(true).setMaxLength(25))),

  async autocomplete(interaction) {
    const q = String(interaction.options.getFocused() || '').toLowerCase();
    const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];
    await interaction.respond(zones.filter((z) => z.toLowerCase().includes(q)).slice(0, 25).map((z) => ({ name: z, value: z })));
  },

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    if (!C.on(ctx, NEEDS[sub])) throw new UserError('This feature is turned off right now.');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const me = sub === 'whospeaks' ? null : C.mustLink(ctx, interaction.user.id);

    if (sub === 'mynext') {
      const c = await people.nextRankChecklist(ctx, me.robloxId);
      const title = c.next ? `Next rank: ${c.next.name}` : 'Your rank';
      return interaction.editReply({ embeds: [embed(c.ready ? COLORS.ok : COLORS.info, title, `You're **${C.esc(c.current.name)}**.\n\n${people.checklistText(c)}`)] });
    }
    if (sub === 'stats') {
      const s = people.myStats(ctx, me.robloxId, interaction.user.id);
      const e = embed(COLORS.info, `Your stats, ${me.name}`, null).addFields(
        { name: 'This week', value: `${s.week.sessions} session${s.week.sessions === 1 ? '' : 's'}${s.quota ? ` of ${s.quota}` : ''} · ${s.week.hosted} hosted · ${s.week.minutes} min`, inline: false },
        { name: 'Last 30 days', value: `${s.month.sessions} sessions · ${s.month.hosted} hosted · ${s.month.minutes} min`, inline: false },
        { name: 'All time', value: `${s.total} sessions`, inline: true },
        { name: 'Streak', value: `${s.streak} day${s.streak === 1 ? '' : 's'}`, inline: true },
        { name: 'Kudos', value: `${s.kudos.month} this month · ${s.kudos.total} total`, inline: true },
        { name: 'Trainings', value: s.trainings.length ? s.trainings.join(', ') : 'none yet', inline: true },
        { name: 'Strikes', value: String(s.strikes), inline: true },
        { name: 'Knowledge checks', value: s.quiz.right + s.quiz.wrong ? `${s.quiz.right} of ${s.quiz.right + s.quiz.wrong} right` : 'none yet', inline: true },
      );
      if (s.noShows) e.addFields({ name: 'Missed shifts (30 days)', value: String(s.noShows), inline: true });
      // From the CafeExtras game script (if it's in the game)
      const live = require('../../more/live');
      const orders = await live.ordersByDay(ctx, 14).catch(() => null);
      const mine = orders && (orders.staff || orders.top).find((t) => Number(t.id) === Number(me.robloxId));
      if (orders) e.addFields({ name: 'Orders this week', value: String(mine ? mine.orders : 0), inline: true });
      const practice = await live.practiceBest(ctx, me.robloxId).catch(() => null);
      if (practice) e.addFields({ name: 'Practice till best', value: `${practice.best} orders (${practice.rounds} rounds)`, inline: true });
      return interaction.editReply({ embeds: [e] });
    }
    if (sub === 'onboarding') {
      const o = people.onboardingStatus(ctx, me.robloxId);
      const mentor = o.mentor && o.mentor.mentorName ? `Your mentor: **${C.esc(o.mentor.mentorName)}**${C.discordOf(ctx, o.mentor.mentorId) ? ` (<@${C.discordOf(ctx, o.mentor.mentorId)}>)` : ''}\n\n` : '';
      const buttons = [];
      if (!o.items.find((i) => i.key === 'rules').ok) buttons.push(C.btn(`ao|mentors|rules|${me.robloxId}`, "I've read the rules", C.ButtonStyle.Primary));
      if (o.mentor && o.mentor.mentorId && !o.items.find((i) => i.key === 'mentor').ok) buttons.push(C.btn(`ao|mentors|met|${me.robloxId}`, "I've said hi to my mentor"));
      return interaction.editReply({ embeds: [embed(COLORS.info, 'Your first steps', `${mentor}${o.items.map((i) => `${i.ok ? '✅' : '⬜'} ${i.label}`).join('\n')}`)], components: buttons.length ? [C.row(...buttons)] : [] });
    }
    if (sub === 'languages') {
      const list = people.setLanguages(ctx, me.robloxId, me.name, interaction.options.getString('languages', true));
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Saved', list.length ? `You speak: ${list.join(', ')}` : 'Languages cleared.')] });
    }
    if (sub === 'timezone') {
      const tz = people.setTimezone(ctx, me.robloxId, me.name, interaction.options.getString('zone', true));
      const now = new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Saved', `Your time zone is **${tz}** (it's ${now} there now).`)] });
    }
    if (sub === 'availability') {
      const a = people.setAvailability(ctx, me.robloxId, me.name, { days: interaction.options.getString('days', true), from: interaction.options.getString('from', true), to: interaction.options.getString('until', true), note: interaction.options.getString('note') });
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Saved', `You're usually free: **${people.availabilityText(a)}**.\nManagers see this when they book shifts.`)] });
    }
    if (sub === 'oncall') {
      const on = interaction.options.getBoolean('on', true);
      C.sp(ctx).person(me.robloxId, me.name).oncall = on;
      C.sp(ctx).save();
      return interaction.editReply({ embeds: [embed(COLORS.ok, on ? "You're on call" : 'On call: off', on ? "You'll be pinged when the cafe needs extra help. Turn it off any time." : "You won't be pinged for extra help.")] });
    }
    // whospeaks
    const list = people.whoSpeaks(ctx, interaction.options.getString('language', true));
    const lines = list.slice(0, 20).map((p) => { const d = C.discordOf(ctx, p.robloxId); return `• **${C.esc(p.name)}**${d ? ` (<@${d}>)` : ''}: ${p.languages.join(', ')}`; });
    return interaction.editReply({ embeds: [embed(COLORS.info, `Staff who speak ${interaction.options.getString('language', true)}`, lines.length ? lines.join('\n') : 'Nobody has listed that language yet. Staff can add theirs with `/staff languages`.')] });
  },
};
