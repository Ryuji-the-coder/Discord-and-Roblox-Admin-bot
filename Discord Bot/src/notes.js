'use strict';

/**
 * Private staff notes on Roblox players. They live in the action history
 * (data/history.json) as "Staff note" entries, added with /note or the dashboard.
 */

const NOTE = 'Staff note';

/** A player's notes, newest first. */
function listNotes(ctx, userId) {
  return ctx.history
    .list(userId)
    .filter((e) => e.action === NOTE)
    .reverse()
    .map((e) => ({ at: e.at, text: e.reason || '', by: e.moderatorTag || 'unknown' }));
}

/** Removes one note (found by the time it was saved). Returns it, or null if it's already gone. */
function removeNote(ctx, userId, at) {
  const when = Number(at);
  if (!Number.isFinite(when)) return null;
  const gone = ctx.history.removeWhere(userId, (e) => e.action === NOTE && Number(e.at) === when);
  return gone.length ? { at: gone[0].at, text: gone[0].reason || '', by: gone[0].moderatorTag || 'unknown' } : null;
}

/**
 * Notes for whatever has been typed as the user (a username or user ID), without
 * asking Roblox, so it's quick enough for Discord's autocomplete.
 */
function notesForTyped(ctx, typed) {
  const q = String(typed || '').trim().toLowerCase();
  if (!q) return [];
  for (const [userId, list] of Object.entries(ctx.history.data || {})) {
    const notes = list.filter((e) => e.action === NOTE);
    if (!notes.length) continue;
    const name = String((notes[notes.length - 1] && notes[notes.length - 1].name) || '').toLowerCase();
    if (userId === q || name === q) return listNotes(ctx, userId);
  }
  return [];
}

module.exports = { NOTE, listNotes, removeNote, notesForTyped };
