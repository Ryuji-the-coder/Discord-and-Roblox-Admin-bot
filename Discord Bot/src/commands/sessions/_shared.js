'use strict';

/** Shared bits for the shift and training slot commands (/sessions, /claim, /unclaim, /concludeshift, /concludetraining). */

const { UserError } = require('../../errors');
const { SESSION_TYPES } = require('../../hosting');
const { shortWhen, ScheduleStore } = require('../../sessions');

let fallback = null;
function store(ctx) {
  if (ctx.schedule) return ctx.schedule;
  if (!fallback) fallback = new ScheduleStore();
  return fallback;
}

/** The Roblox account someone linked with /verify, as a slot member. */
function linkedPerson(ctx, interaction) {
  const link = ctx.links ? ctx.links.get(interaction.user.id) : null;
  if (!link || !link.robloxId) throw new UserError('Link your Roblox account first: type `/verify` with your Roblox username. Claims use your Roblox name and avatar.');
  return { id: Number(link.robloxId), name: link.name, via: `Discord (${interaction.user.tag})`, discordId: interaction.user.id };
}

const DAY = 86_400_000;
const NONE = 'none';

/** "Shift · today 19:00 · host open, co-host open" */
function slotLabel(slot, now = Date.now()) {
  const spots = [];
  spots.push(slot.host ? `host ${slot.host.name}` : 'host open');
  spots.push(slot.cohost ? `co-host ${slot.cohost.name}` : 'co-host open');
  if (slot.helperSpots) spots.push(`helpers ${slot.helpers.length}/${slot.helperSpots}`);
  const d = new Date(slot.at);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.floor((d.getTime() - today.getTime()) / DAY);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const when = days === 0 ? `Today ${time}` : days === 1 ? `Tomorrow ${time}` : shortWhen(slot.at);
  return `${SESSION_TYPES[slot.type].label} · ${when} · ${spots.join(', ')}`.slice(0, 100);
}

/** Words a slot can be found by: type, day name, date, today/tomorrow, time, who claimed it. */
function searchText(slot, now = Date.now()) {
  const d = new Date(slot.at);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.floor((d.getTime() - today.getTime()) / DAY);
  return [
    slotLabel(slot, now),
    SESSION_TYPES[slot.type].label,
    slot.type,
    d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
    `${d.getDate()}/${d.getMonth() + 1}`,
    d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    d.toLocaleTimeString('en-GB', { hour: 'numeric', hour12: true }).replace(' ', ''),
    days === 0 ? 'today' : days === 1 ? 'tomorrow' : '',
    slot.host ? '' : 'open',
  ].join(' ').toLowerCase();
}

/** Slots that match what's typed (every word must match). */
function matchSlots(slots, typed, now = Date.now()) {
  const words = String(typed || '').toLowerCase().replace(/[^a-z0-9:/ ]/g, ' ').split(/\s+/).filter(Boolean);
  return slots.filter((s) => {
    const text = searchText(s, now);
    return words.every((w) => text.includes(w));
  });
}

/** Autocomplete list of slots. Explains why the list is empty instead of "No options". */
async function respondWithSlots(interaction, slots, { empty = 'Nothing is booked yet. Ask a manager to book shifts and training.' } = {}) {
  const typed = interaction.options.getFocused();
  const now = Date.now();
  const hits = matchSlots(slots, typed, now);
  let choices = hits.slice(0, 25).map((s) => ({ name: slotLabel(s, now), value: s.id }));
  if (!slots.length) choices = [{ name: `ℹ️ ${empty}`.slice(0, 100), value: NONE }];
  else if (!choices.length) choices = [{ name: `ℹ️ Nothing matches "${String(typed).slice(0, 30)}". Try shift, training, today, tomorrow or a day.`.slice(0, 100), value: NONE }];
  await interaction.respond(choices);
}

/** The slot picked from the list, or one found from what was typed. */
function pickSlot(slots, input, { empty = 'Nothing is booked yet.', command = '/claim' } = {}) {
  const value = String(input || '').trim();
  if (!value || value === NONE) throw new UserError(slots.length ? 'Pick a session from the list that pops up.' : empty);
  const exact = slots.find((s) => s.id === value);
  if (exact) return exact;
  const hits = matchSlots(slots, value);
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new UserError(`No booked session matches "${value.slice(0, 40)}". Type ${command} again and pick one from the list that pops up.`);
  throw new UserError(`"${value.slice(0, 40)}" matches ${hits.length} sessions. Pick one from the list that pops up.`);
}

module.exports = { store, linkedPerson, slotLabel, respondWithSlots, pickSlot, matchSlots, NONE };
