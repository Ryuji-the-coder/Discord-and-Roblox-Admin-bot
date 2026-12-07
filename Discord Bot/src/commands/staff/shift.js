'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { shifts, C } = require('../../staffplus');

const LABEL = { shift: 'Shift', training: 'Training' };

module.exports = {
  access: 'host',
  addon: 'shifttools',
  data: new SlashCommandBuilder()
    .setName('shift')
    .setDescription('Handover notes, your shift calendar and swaps')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('handover').setDescription('Leave a note for the next host')
      .addStringOption((o) => o.setName('note').setDescription('e.g. "Kitchen till is buggy, use till 2"').setRequired(true).setMaxLength(800))
      .addStringOption((o) => o.setName('for').setDescription('Shift or training (default: shift)').addChoices({ name: 'Shift', value: 'shift' }, { name: 'Training', value: 'training' })))
    .addSubcommand((s) => s.setName('notes').setDescription('Read the latest handover notes'))
    .addSubcommand((s) => s.setName('calendar').setDescription('Get a calendar link for the shifts you claim'))
    .addSubcommand((s) => s.setName('swap').setDescription("Can't make it? Offer your spot to someone else")
      .addStringOption((o) => o.setName('slot').setDescription('Which of your slots').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('reason').setDescription('Optional').setMaxLength(200))),

  async autocomplete(interaction, ctx) {
    const link = C.linkOf(ctx, interaction.user.id);
    if (!link) return interaction.respond([{ name: 'ℹ️ Link your Roblox account first with /verify', value: 'none' }]);
    const mine = shifts.mySlots(ctx, { id: link.robloxId, name: link.name });
    if (!mine.length) return interaction.respond([{ name: "ℹ️ You haven't claimed any upcoming slots", value: 'none' }]);
    const when = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
    return interaction.respond(mine.slice(0, 25).map(({ slot, role }) => ({ name: `${LABEL[slot.type]} ${when(slot.at)} (${shifts.ROLE_NAMES[role]})`.slice(0, 100), value: slot.id })));
  },

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (sub === 'notes') {
      const list = shifts.latestHandovers(ctx);
      return interaction.editReply({ embeds: [embed(COLORS.info, '📝 Handover notes', list.length ? shifts.handoverText(list) : 'No handover notes in the last 3 days.')] });
    }
    const me = C.mustLink(ctx, interaction.user.id);
    if (sub === 'handover') {
      shifts.addHandover(ctx, { type: interaction.options.getString('for') || 'shift', from: me.name, note: interaction.options.getString('note', true) });
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Handover saved', "The next host will see it in their reminder, and anyone can read it with `/shift notes`.")] });
    }
    if (sub === 'calendar') {
      const url = shifts.calendarLink(ctx, me.robloxId);
      return interaction.editReply({ embeds: [embed(COLORS.info, '📅 Your shift calendar', `Add this link to your calendar app as a **subscription** (not a download), and the shifts you claim appear by themselves:\n\`${url}\`\n\n**iPhone:** Settings > Apps > Calendar > Calendar Accounts > Add Account > Other > Add Subscribed Calendar, then paste it.\n**Google Calendar (computer):** Other calendars > + > From URL.\n\nKeep the link private: anyone with it can see your shifts.`)] });
    }
    // swap
    const slotId = interaction.options.getString('slot', true);
    if (slotId === 'none') throw new UserError('Pick one of your slots from the list.');
    const r = await shifts.offerSwap(ctx, interaction.client, { slotId, who: { id: me.robloxId, name: me.name }, discordId: interaction.user.id, reason: interaction.options.getString('reason') });
    return interaction.editReply({ embeds: [embed(COLORS.ok, 'Swap offered', `Your ${shifts.ROLE_NAMES[r.role].toLowerCase()} spot is up for grabs: ${r.url}\nYou keep it until someone takes it, and you'll get a DM when they do.`)] });
  },
};
