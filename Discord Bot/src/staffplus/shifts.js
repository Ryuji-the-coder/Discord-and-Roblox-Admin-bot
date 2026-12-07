'use strict';

/** Shift tools: handover notes, calendar feed, swaps, no-shows, ghost shifts, day-before reminders. */

const { UserError } = require('../errors');
const C = require('./common');
const { newId } = require('./store');

const { DAY, sp, esc } = C;

const LABEL = { shift: 'Shift', training: 'Training' };
const ROLE_NAMES = { host: 'Host', cohost: 'Co-host', helper: 'Helper' };
const samePerson = (a, b) => a && b && ((a.id && b.id && Number(a.id) === Number(b.id)) || (!a.id && !b.id && String(a.name).toLowerCase() === String(b.name).toLowerCase()));

// ---------- handover notes ----------

function addHandover(ctx, { type = 'shift', from, note }) {
  const text = String(note || '').replace(/\r/g, '').trim().slice(0, 800);
  if (text.length < 3) throw new UserError('Write a short note for the next host.');
  const store = sp(ctx);
  const item = { id: newId(), type, from: String(from).slice(0, 40), note: text, at: Date.now(), readBy: [] };
  store.handovers.push(item);
  store.save();
  return item;
}

/** The latest handover notes (last 3 days), newest first. */
function latestHandovers(ctx, type = null, now = Date.now()) {
  return sp(ctx).handovers.filter((h) => (!type || h.type === type) && now - h.at < 3 * DAY).reverse().slice(0, 3);
}

function handoverText(list) {
  return list.map((h) => `**${esc(h.from)}** (<t:${Math.floor(h.at / 1000)}:R>): ${esc(h.note)}`).join('\n\n').slice(0, 1000);
}

// ---------- calendar feed (.ics) ----------

const icsDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Calendar of the slots this person has claimed (and open slots they could claim, if asked). */
function calendarFor(ctx, robloxId, now = Date.now()) {
  const root = C.rootOf(ctx);
  const me = { id: Number(robloxId) };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dungeons Cafe//Shifts//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Dungeons Cafe shifts', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const slot of root.schedule ? root.schedule.upcoming(now) : []) {
    let role = null;
    if (samePerson(slot.host, me)) role = 'host';
    else if (samePerson(slot.cohost, me)) role = 'cohost';
    else if ((slot.helpers || []).some((h) => samePerson(h, me))) role = 'helper';
    if (!role) continue;
    const label = LABEL[slot.type] || 'Session';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${slot.id}-${robloxId}@dungeonscafe`,
      `DTSTAMP:${icsDate(now)}`,
      `DTSTART:${icsDate(slot.at)}`,
      `DTEND:${icsDate(slot.at + 60 * 60_000)}`,
      `SUMMARY:${icsText(`Dungeons Cafe ${label.toLowerCase()} (${ROLE_NAMES[role]})`)}`,
      `DESCRIPTION:${icsText(`You're the ${ROLE_NAMES[role].toLowerCase()}.${slot.note ? ` ${slot.note}` : ''} Can't make it? Use /unclaim or /shift swap in Discord.`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Shift soon', 'TRIGGER:-PT30M', 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  // Lines over 75 characters are folded, as the format asks
  return lines.map((l) => (l.length <= 74 ? l : l.match(/.{1,73}/g).join('\r\n '))).join('\r\n') + '\r\n';
}

function calendarLink(ctx, robloxId) {
  const base = String(C.rootOf(ctx).config.dashboardUrl || '').replace(/\/+$/, '');
  if (!base) throw new UserError('Calendar links need DASHBOARD_URL in settings.txt. Ask the owner.');
  return `${base}/cal/${sp(ctx).calToken(robloxId)}.ics`;
}

// ---------- swaps ----------

/** Slots this person has claimed: [{ slot, role }] */
function mySlots(ctx, who, now = Date.now()) {
  const root = C.rootOf(ctx);
  const out = [];
  for (const slot of root.schedule ? root.schedule.upcoming(now) : []) {
    const role = root.schedule.roleOf(slot, who);
    if (role) out.push({ slot, role });
  }
  return out;
}

async function offerSwap(ctx, client, { slotId, who, discordId, reason }) {
  const root = C.rootOf(ctx);
  const slot = root.schedule && root.schedule.get(slotId);
  if (!slot) throw new UserError('That slot has already happened or been cancelled.');
  const role = root.schedule.roleOf(slot, who);
  if (!role) throw new UserError("You haven't claimed a spot on that slot.");
  const s = root.addons.settings('shifttools');
  const channelId = s.swapChannelId || root.config.sessionReminderChannelId;
  if (!channelId) throw new UserError('Ask a manager to pick a swap channel in the Shift tools add-on.');
  const unix = Math.floor(slot.at / 1000);
  const msg = await C.post(client, channelId, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle(`🔁 Spot up for grabs: ${ROLE_NAMES[role].toLowerCase()}`).setDescription(`**${esc(who.name)}** can't make the ${(LABEL[slot.type] || 'session').toLowerCase()} on <t:${unix}:F> (<t:${unix}:R>).${reason ? `\n> ${esc(String(reason).slice(0, 200))}` : ''}\n\nPress the button to take their spot. You need to have used /verify.`)],
    components: [C.row(C.btn(`ao|shifttools|take|${slot.id}.${role}.${who.id || ''}`, `Take the ${ROLE_NAMES[role].toLowerCase()} spot`, C.ButtonStyle.Success))],
  });
  if (!msg) throw new UserError("Couldn't post in the swap channel. Check the bot can send messages there.");
  return { slot, role, url: msg.url };
}

/** Checks a swap could happen (without doing it). Returns { slot, holder }. */
function checkSwap(ctx, { slotId, role, fromId, taker }) {
  const root = C.rootOf(ctx);
  const slot = root.schedule && root.schedule.get(slotId);
  if (!slot) throw new UserError('That slot has already happened or been cancelled.');
  const holder = role === 'host' ? slot.host : role === 'cohost' ? slot.cohost : (slot.helpers || []).find((h) => String(h.id) === String(fromId));
  if (!holder || (fromId && String(holder.id) !== String(fromId))) throw new UserError('Someone already took that spot, or it was given up.');
  if (samePerson(holder, taker)) throw new UserError("That's your own spot.");
  if (root.schedule.roleOf(slot, taker)) throw new UserError('You already have a spot on that slot.');
  if (role === 'host') require('../features/staff').checkCanHost(root, taker);
  return { slot, holder };
}

/** Someone pressed "Take this spot" (or a manager approved it). */
function takeSwap(ctx, { slotId, role, fromId, taker }) {
  const root = C.rootOf(ctx);
  const { slot, holder } = checkSwap(ctx, { slotId, role, fromId, taker });
  root.schedule.unclaim(slot.id, holder);
  try {
    root.schedule.claim(slot.id, role, taker);
  } catch (err) {
    root.schedule.claim(slot.id, role, holder); // put it back
    throw err;
  }
  return { slot, role, from: holder };
}

// ---------- after a session: ghost shifts and no-shows ----------

/** Players in the game for long enough during a session. null if the bot wasn't watching. */
function playersAt(ctx, session) {
  if (!session.lastSample) return null;
  const min = C.rootOf(ctx).addons.settings('attendance').minMinutes;
  return Object.values(session.attendance || {}).filter((a) => a.minutes >= min).length;
}

/** True if a session counts as a ghost shift (no shift points). Records it. */
function isGhost(ctx, session) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('shifttools')) return false;
  const min = root.addons.settings('shifttools').ghostMinPlayers;
  if (!min) return false;
  const n = playersAt(ctx, session);
  if (n === null || n >= min) return false;
  const store = sp(ctx);
  if (!store.ghosts.some((g) => g.sessionId === session.id)) {
    store.ghosts.push({ sessionId: session.id, type: session.type, host: session.host ? session.host.name : '', at: session.startsAt || session.at, players: n, why: `${n} player${n === 1 ? '' : 's'} (needs ${min})` });
    store.save();
  }
  return true;
}

/** Checks finished booked sessions for people who claimed a spot but weren't there. */
async function checkNoShows(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('shifttools') || !root.addons.settings('shifttools').noShows || !root.sessionLog) return [];
  const min = root.addons.settings('attendance').minMinutes;
  const store = sp(ctx);
  const found = [];
  let changed = false;
  for (const s of root.sessionLog.items) {
    if (s.spChecked || s.source !== 'schedule') continue;
    const over = s.endedAt || (now - s.at > 8 * 3600_000 ? now : null);
    if (!over) continue;
    s.spChecked = true;
    changed = true;
    if (!s.lastSample) continue; // the bot wasn't watching the game
    const team = [s.host && { ...s.host, role: 'host' }, s.cohost && { ...s.cohost, role: 'cohost' }, ...(s.helpers || []).map((h) => ({ ...h, role: 'helper' }))].filter((p) => p && p.id);
    for (const p of team) {
      const a = s.attendance && s.attendance[p.id];
      if (a && a.minutes >= Math.min(min, 5)) continue;
      const item = { robloxId: Number(p.id), name: p.name, slotAt: s.startsAt || s.at, type: s.type, role: p.role, at: now };
      store.noShows.push(item);
      found.push(item);
    }
  }
  if (changed) root.sessionLog.save();
  if (found.length) {
    store.save();
    const lines = found.map((f) => `• **${esc(f.name)}** (${ROLE_NAMES[f.role].toLowerCase()}, ${(LABEL[f.type] || '').toLowerCase()} <t:${Math.floor(f.slotAt / 1000)}:f>): ${store.noShows.filter((n) => n.robloxId === f.robloxId && n.at > now - 30 * DAY).length} in 30 days`);
    await C.tellManagers(ctx, client, 'Claimed a spot but didn\'t show up', lines.join('\n'));
  }
  return found;
}

// ---------- day-before reminders ----------

async function remindDayBefore(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('shifttools') || !root.addons.settings('shifttools').reminder24h || !root.schedule) return 0;
  let sent = 0;
  for (const slot of root.schedule.upcoming(now)) {
    if (slot.at - now > DAY || slot.at - now < 20 * 3600_000) continue;
    const done = new Set(slot.reminded24 || []);
    const { claimers } = require('../sessions');
    for (const p of claimers(slot)) {
      const key = p.id ? `id:${p.id}` : `name:${String(p.name).toLowerCase()}`;
      if (done.has(key)) continue;
      done.add(key);
      const d = p.discordId || (p.id ? C.discordOf(root, p.id) : null);
      const unix = Math.floor(slot.at / 1000);
      if (d && (await C.dm(client, d, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle(`📅 Tomorrow: ${(LABEL[slot.type] || 'session').toLowerCase()}`).setDescription(`You're the **${ROLE_NAMES[p.role].toLowerCase()}** <t:${unix}:F> (<t:${unix}:R>).\nCan't make it? Use \`/shift swap\` or \`/unclaim\` so someone else can take it.`)] }))) sent += 1;
    }
    slot.reminded24 = [...done];
    root.schedule.save();
  }
  return sent;
}

module.exports = {
  checkSwap, addHandover, latestHandovers, handoverText, calendarFor, calendarLink, mySlots, offerSwap, takeSwap, playersAt, isGhost, checkNoShows, remindDayBefore, ROLE_NAMES, samePerson };
