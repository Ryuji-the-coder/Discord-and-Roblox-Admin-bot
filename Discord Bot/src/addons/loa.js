'use strict';

/**
 * Add-on: leave of absence.
 * /loa request → a message in the LOA channel with Approve / Deny buttons
 * (and on the dashboard). Approved leave excuses staff from quotas.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { UserError, findMember } = require('../errors');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { COLORS } = require('../util');

const DAY = 86_400_000;
const STATUS = { pending: 'Waiting for a decision', approved: 'Approved', denied: 'Denied', ended: 'Ended', cancelled: 'Cancelled' };

/** "1/12", "01/12/2026", "2026-12-01", "today", "tomorrow" → the start of that day (UK). */
function parseDay(text, now = Date.now()) {
  const t = String(text || '').trim().toLowerCase();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (t === 'today') return today.getTime();
  if (t === 'tomorrow') return today.getTime() + DAY;
  let d = null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = m ? null : /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(t);
  if (m) {
    let year = m[3] ? Number(m[3]) : today.getFullYear();
    if (year < 100) year += 2000;
    d = new Date(year, Number(m[2]) - 1, Number(m[1]));
    // "1/1" in December means next year
    if (!m[3] && d.getTime() < today.getTime() - 30 * DAY) d.setFullYear(year + 1);
  }
  if (!d || Number.isNaN(d.getTime())) throw new UserError(`I couldn't read the date "${text}". Use day/month, like 24/12 or 24/12/2026.`);
  if (m && (d.getDate() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1)) throw new UserError(`"${text}" isn't a real date.`);
  return d.getTime();
}

const dayText = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

class LoaStore {
  constructor(file = path.join(DATA_DIR, 'loa.json')) {
    this.file = file;
    const saved = readJson(file, []);
    this.items = Array.isArray(saved) ? saved : [];
  }

  save() {
    writeJson(this.file, this.items);
  }

  get(id) {
    return this.items.find((x) => x.id === String(id)) || null;
  }

  /** Newest first. */
  list() {
    return [...this.items].sort((a, b) => b.created - a.created);
  }

  /** Approved leave for a Roblox user that overlaps from..to, or null. */
  activeFor(robloxId, from = Date.now(), to = Date.now()) {
    return this.items.find((x) => x.status === 'approved' && Number(x.robloxId) === Number(robloxId) && x.start <= to && x.end >= from) || null;
  }

  add({ discordId, robloxId, name, start, end, reason, guildId = null }, maxDays, now = Date.now()) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    if (start < today.getTime()) throw new UserError('Leave can\'t start in the past.');
    if (end < start) throw new UserError('The end date is before the start date.');
    const days = Math.round((end - start) / DAY) + 1;
    if (days > maxDays) throw new UserError(`Leave can be up to ${maxDays} days. Ask a manager if you need longer.`);
    const open = this.items.find((x) => x.discordId === String(discordId) && (x.status === 'pending' || (x.status === 'approved' && x.end >= today.getTime())));
    if (open) throw new UserError(`You already have leave ${open.status === 'pending' ? 'waiting for a decision' : `approved until ${dayText(open.end)}`}. Use /loa end to finish it first.`);
    const item = {
      id: crypto.randomBytes(5).toString('hex'),
      discordId: String(discordId),
      robloxId: robloxId ? Number(robloxId) : null,
      name: String(name).slice(0, 40),
      start,
      end: end + DAY - 1, // to the end of the last day
      days,
      reason: String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 300),
      status: 'pending',
      created: now,
      decidedBy: null,
      decidedAt: null,
      messageId: null,
      channelId: null,
      roleGiven: false,
      guildId: guildId ? String(guildId) : null, // the Discord server it was asked in (null = main)
    };
    this.items.push(item);
    if (this.items.length > 500) this.items.splice(0, this.items.length - 500);
    this.save();
    return item;
  }
}

function loaEmbed(item) {
  const color = { pending: COLORS.warn, approved: COLORS.ok, denied: COLORS.danger, ended: COLORS.neutral, cancelled: COLORS.neutral }[item.status] || COLORS.info;
  const e = new EmbedBuilder()
    .setColor(color)
    .setTitle(`Leave of absence: ${item.name}`)
    .addFields(
      { name: 'From', value: dayText(item.start), inline: true },
      { name: 'Until', value: dayText(item.end), inline: true },
      { name: 'Days', value: String(item.days), inline: true },
      { name: 'Reason', value: item.reason || 'No reason given' },
      { name: 'Status', value: `${STATUS[item.status]}${item.decidedBy ? ` by ${item.decidedBy}` : ''}` },
    )
    .setDescription(`<@${item.discordId}>${item.robloxId ? ` · [Roblox profile](https://www.roblox.com/users/${item.robloxId}/profile)` : ''}`)
    .setFooter({ text: `LOA ${item.id}` })
    .setTimestamp(item.created);
  return e;
}

function loaButtons(item) {
  if (item.status !== 'pending') return [];
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ao|loa|approve|${item.id}`).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ao|loa|deny|${item.id}`).setLabel('Deny').setStyle(ButtonStyle.Danger),
  )];
}

/** Posts a new request in the LOA channel. */
async function postRequest(ctx, client, item) {
  require('../features').notifyStaff(ctx, 'leave', { title: 'Leave request', body: `${item.name}: ${dayText(item.start)} to ${dayText(item.end)}`, url: '/#activity' });
  const channelId = ctx.addons.settings('loa').channelId;
  const channel = channelId && client ? await client.channels.fetch(channelId).catch(() => null) : null;
  if (!channel || typeof channel.send !== 'function') return false;
  const msg = await channel.send({ embeds: [loaEmbed(item)], components: loaButtons(item), allowedMentions: { parse: [] } }).catch(() => null);
  if (msg) {
    item.messageId = msg.id;
    item.channelId = channel.id;
    ctx.loa.save();
  }
  return Boolean(msg);
}

/** Updates the message in the LOA channel after a change. */
async function refreshMessage(ctx, client, item) {
  if (!item.channelId || !item.messageId || !client) return;
  const channel = await client.channels.fetch(item.channelId).catch(() => null);
  const msg = channel && channel.messages ? await channel.messages.fetch(item.messageId).catch(() => null) : null;
  if (msg) await msg.edit({ embeds: [loaEmbed(item)], components: loaButtons(item) }).catch(() => {});
}

/** Approve or deny. by = who decided (a name). */
async function decide(ctx, client, id, approve, by) {
  const item = ctx.loa.get(id);
  if (!item) throw new UserError('That leave request no longer exists.');
  if (item.status !== 'pending') throw new UserError(`That request was already ${STATUS[item.status].toLowerCase()}${item.decidedBy ? ` by ${item.decidedBy}` : ''}.`);
  item.status = approve ? 'approved' : 'denied';
  item.decidedBy = String(by).slice(0, 80);
  item.decidedAt = Date.now();
  ctx.loa.save();
  await refreshMessage(ctx, client, item);
  const told = await require('../outbox').tell(client, item.discordId, approve
    ? `✅ Your leave of absence from ${dayText(item.start)} to ${dayText(item.end)} was approved. Enjoy your break!`
    : `❌ Your leave of absence from ${dayText(item.start)} to ${dayText(item.end)} was denied. Speak to a manager if you have questions.`);
  Object.defineProperty(item, 'dmNote', { value: told, enumerable: false, configurable: true }); // v52.2: says whether the DM really went (never saved)
  await checkRoles(ctx, client);
  return item;
}

/** Ends leave early (or cancels a pending request). */
async function endLeave(ctx, client, id, by) {
  const item = ctx.loa.get(id);
  if (!item) throw new UserError('That leave request no longer exists.');
  if (item.status === 'pending') item.status = 'cancelled';
  else if (item.status === 'approved') {
    item.status = 'ended';
    item.end = Math.min(item.end, Date.now());
  } else throw new UserError(`That leave is already ${STATUS[item.status].toLowerCase()}.`);
  item.decidedBy = item.decidedBy || String(by).slice(0, 80);
  ctx.loa.save();
  await refreshMessage(ctx, client, item);
  await checkRoles(ctx, client);
  return item;
}

/** Gives the "on leave" role when leave starts and takes it away when it ends; marks finished leave as ended. */
async function checkRoles(ctx, client, now = Date.now()) {
  if (!ctx.loa) return;
  const { scopeCtx } = require('../servers');
  let changed = false;
  for (const item of ctx.loa.items) {
    const sctx = scopeCtx(ctx, item.guildId); // that server's add-on settings
    const on = sctx.addons.enabled('loa');
    const roleId = sctx.addons.settings('loa').roleId;
    const guild = client && client.guilds ? client.guilds.cache.get(sctx.config.serverId) : null;
    const onLeave = item.status === 'approved' && item.start <= now && item.end >= now;
    if (item.status === 'approved' && item.end < now) {
      item.status = 'ended';
      changed = true;
    }
    if (!roleId || !guild) continue;
    if (onLeave && !item.roleGiven && on) {
      const member = await guild.members.fetch(item.discordId).catch(() => null);
      if (member) await member.roles.add(roleId, 'Leave of absence started').then(() => { item.roleGiven = true; changed = true; }, () => {});
    } else if (!onLeave && item.roleGiven) {
      try {
        const member = await findMember(guild, item.discordId);
        if (member) await member.roles.remove(roleId, 'Leave of absence ended');
        item.roleGiven = false;
        changed = true;
      } catch (err) {
        if (err.code === 10011) { item.roleGiven = false; changed = true; } // the role was deleted
        // otherwise tried again next time (v52.1: they used to keep the role if Discord didn't answer)
      }
    }
  }
  if (changed) ctx.loa.save();
}

function loaRow(item) {
  return { id: item.id, name: item.name, robloxId: item.robloxId, discordId: item.discordId, start: item.start, end: item.end, days: item.days, reason: item.reason, status: item.status, statusText: STATUS[item.status], decidedBy: item.decidedBy, created: item.created, guildId: item.guildId || null };
}

module.exports = { LoaStore, parseDay, dayText, postRequest, decide, endLeave, checkRoles, loaRow, STATUS };
