'use strict';

/** Small shared helpers for the staff plus features. */

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { StaffPlusStore } = require('./store');
const { UserError } = require('../errors');
const { COLORS } = require('../util');

const DAY = 86_400_000;

/** The shared store (on the main ctx, so every server sees the same data). */
function sp(ctx) {
  const root = (ctx && ctx.rootCtx) || ctx;
  if (!root.staffplus) root.staffplus = new StaffPlusStore();
  return root.staffplus;
}

const rootOf = (ctx) => (ctx && ctx.rootCtx) || ctx;

/** Add-on settings: shared add-ons always come from the main server. */
function settings(ctx, addon) {
  const { ADDONS } = require('../addons/registry');
  const def = ADDONS[addon];
  const store = def && def.shared ? rootOf(ctx).addons : ctx.addons;
  return store.settings(addon);
}
function on(ctx, addon) {
  const { ADDONS } = require('../addons/registry');
  const def = ADDONS[addon];
  const store = def && def.shared ? rootOf(ctx).addons : ctx.addons;
  return Boolean(store && store.enabled(addon));
}

/** The Roblox account linked to a Discord user (via /verify), or an error. */
function mustLink(ctx, discordId) {
  const link = ctx.links && ctx.links.get(String(discordId));
  if (!link) throw new UserError('Link your Roblox account first: type `/verify` with your Roblox username.');
  return { robloxId: Number(link.robloxId), name: link.name };
}
const linkOf = (ctx, discordId) => {
  const l = ctx.links && ctx.links.get(String(discordId));
  return l ? { robloxId: Number(l.robloxId), name: l.name } : null;
};
const discordOf = (ctx, robloxId) => (ctx.links && robloxId ? ctx.links.findByRoblox(Number(robloxId)) : null);

/**
 * Sends to a channel by ID. Returns the message or null.
 * v52.2: `keep` (minutes): if Discord isn't answering, the bot keeps the post and sends it when Discord is back.
 */
async function post(client, channelId, payload, { keep = 0 } = {}) {
  if (!channelId || !client || !client.channels) return null;
  const msg = await require('../outbox').send(client, 'post', channelId, payload, { keepMinutes: keep });
  // v46: posts into a log channel also go to the dashboard's Bot log (and any "every log" channel)
  try {
    await require('../features/botLog').afterPost(channelId, payload);
  } catch {
    // never stops the post
  }
  return msg;
}

/**
 * Edits a message we posted earlier. True = done, false = it's gone (post a new one),
 * null = Discord isn't answering, so nobody knows: leave it for next time (v52.2).
 */
async function editPosted(client, channelId, messageId, payload, { keep = 0 } = {}) {
  if (!channelId || !messageId || !client || !client.channels) return false;
  const outbox = require('../outbox');
  try {
    const ch = await client.channels.fetch(String(channelId));
    const msg = ch && ch.messages ? await ch.messages.fetch(String(messageId)) : null;
    if (!msg) return false;
    await msg.edit(payload);
    return true;
  } catch (err) {
    if (!outbox.notAnswering(err)) return false;
    if (keep) outbox.keep({ kind: 'edit', to: String(channelId), messageId: String(messageId), payload }, keep);
    return null;
  }
}

/** DMs a Discord user. True if it arrived. `keep` (minutes): sent later if Discord isn't answering. */
async function dm(client, discordId, payload, { keep = 0 } = {}) {
  if (!discordId || !client || !client.users) return false;
  return Boolean(await require('../outbox').send(client, 'dm', discordId, payload, { keepMinutes: keep }));
}

/** Managers' channel (staff care setting), or the log channel. */
async function tellManagers(ctx, client, title, text, color = COLORS.warn) {
  const root = rootOf(ctx);
  const channelId = (root.addons && root.addons.settings('staffcare').managerChannelId) || root.config.logChannelId;
  const e = new EmbedBuilder().setColor(color).setTitle(title.slice(0, 250)).setDescription(String(text).slice(0, 4000)).setTimestamp();
  return post(client, channelId, { embeds: [e] }, { keep: 720 });
}

const btn = (id, label, style = ButtonStyle.Secondary, emoji = null) => {
  const b = new ButtonBuilder().setCustomId(id.slice(0, 100)).setLabel(label.slice(0, 80)).setStyle(style);
  if (emoji) b.setEmoji(emoji);
  return b;
};
const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons);

const esc = (s) => String(s ?? '').replace(/[\\*_`~|>[\]]/g, '\\$&');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** UK date text, e.g. "Tue 3 Dec". */
function dayText(ms) {
  return new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
}

/** Hours and minutes in London time. */
function londonParts(ms) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false });
  const parts = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), hh: Number(parts.hour) % 24, mm: Number(parts.minute), dow, date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}` };
}

/** UTC milliseconds for a clock time in London (handles the spring and autumn clock changes). */
function londonWall(y, m, d, hh, mm) {
  const want = Date.UTC(y, m - 1, d, hh, mm);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = londonParts(guess);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
    if (shown === want) break;
    guess += want - shown;
  }
  return guess;
}

/**
 * v50.1: the same UK clock time `days` later. A booking for 18:00 stays at 18:00 after the clocks
 * change (adding 24 hours would move it to 17:00 or 19:00). `hhmm` ("18:00") keeps the first booking's time.
 */
function laterSameUkTime(ms, days, hhmm = null) {
  const p = londonParts(ms);
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  const [hh, mm] = m ? [Number(m[1]), Number(m[2])] : [p.hh, p.mm];
  return londonWall(p.y, p.m, p.d + days, hh, mm);
}

module.exports = { sp, rootOf, settings, on, mustLink, linkOf, discordOf, post, editPosted, dm, tellManagers, btn, row, esc, plural, dayText, londonParts, londonWall, laterSameUkTime, DAY, ButtonStyle, EmbedBuilder, COLORS };
