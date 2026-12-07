'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { COLORS, embed, robloxName, safeText, sendLog } = require('../../util');
const { listNotes, removeNote, notesForTyped } = require('../../notes');

const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('removenote')
    .setDescription('Roblox: remove a staff note from a user')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('note').setDescription('Pick the note to remove (type the username first)').setRequired(true).setAutocomplete(true)),

  async autocomplete(interaction, ctx) {
    const typed = interaction.options.getString('user') || '';
    const notes = notesForTyped(ctx, typed);
    await interaction.respond(
      notes.slice(0, 25).map((n) => ({ name: `${day(n.at)} · ${n.by}: ${n.text}`.slice(0, 100), value: String(n.at) })),
    );
  },

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const user = await findUser(ctx, interaction.options.getString('user', true));
    const picked = interaction.options.getString('note', true);
    const notes = listNotes(ctx, user.id);
    if (!notes.length) throw new UserError(`${robloxName(user)} has no staff notes.`);
    const gone = removeNote(ctx, user.id, picked);
    if (!gone) throw new UserError('That note has already been removed, or it was picked for a different user. Type the username, then pick the note from the list.');
    const result = embed(COLORS.ok, 'Note removed', robloxName(user))
      .addFields({ name: 'Note', value: safeText(gone.text, 500) || '-' }, { name: 'Written by', value: safeText(gone.by, 100), inline: true })
      .setFooter({ text: `${notes.length - 1} note${notes.length - 1 === 1 ? '' : 's'} left · see them with /history` });
    await interaction.editReply({ embeds: [result] });
    await sendLog(ctx, interaction, { action: 'Roblox group: staff note removed', target: `${robloxName(user)}\nID ${user.id}`, details: `Note by ${gone.by}: ${gone.text}`.slice(0, 1000), color: COLORS.warn });
  },
};
