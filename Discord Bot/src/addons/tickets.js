'use strict';

/**
 * Add-on: tickets (support, ban appeals, reports).
 * /ticket → a short form → a private channel for the member and staff, with a Close button.
 * Closing saves a copy of the chat to the transcript channel, then deletes the channel.
 */

const path = require('node:path');
const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } = require('discord.js');
const { UserError } = require('../errors');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { COLORS, hasAccess } = require('../util');

const TYPES = {
  support: { label: 'Support', ask: 'What do you need help with?', emoji: '💬' },
  appeal: { label: 'Ban appeal', ask: 'Your Roblox username, and why you should be unbanned', emoji: '⚖️' },
  report: { label: 'Report a player', ask: 'Who are you reporting, and what happened?', emoji: '🚩' },
};

class TicketStore {
  constructor(file = path.join(DATA_DIR, 'tickets.json')) {
    this.file = file;
    const saved = readJson(file, { seq: 0, items: [] });
    this.seq = Number(saved.seq) || 0;
    this.items = Array.isArray(saved.items) ? saved.items : [];
  }

  save() {
    writeJson(this.file, { seq: this.seq, items: this.items });
  }

  get(id) {
    return this.items.find((x) => x.id === String(id)) || null;
  }

  byChannel(channelId) {
    return this.items.find((x) => x.channelId === String(channelId) && x.status === 'open') || null;
  }

  openFor(discordId) {
    return this.items.find((x) => x.discordId === String(discordId) && x.status === 'open') || null;
  }

  list() {
    return [...this.items].sort((a, b) => b.created - a.created);
  }

  add({ type, discordId, discordTag, details, guildId = null }) {
    this.seq += 1;
    const item = { guildId: guildId ? String(guildId) : null, id: String(this.seq).padStart(4, '0'), type, discordId: String(discordId), discordTag: String(discordTag), details: String(details).slice(0, 1000), status: 'open', created: Date.now(), channelId: null, closedBy: null, closedAt: null };
    this.items.push(item);
    if (this.items.length > 1000) this.items.splice(0, this.items.length - 1000);
    this.save();
    return item;
  }
}

function staffRoles(ctx) {
  const s = ctx.addons.settings('tickets');
  return s.staffRoleIds && s.staffRoleIds.length ? s.staffRoleIds : [...new Set([...ctx.config.groupModRoleIds, ...ctx.config.rankingRoleIds])];
}

function buildModal(type) {
  const t = TYPES[type];
  return new ModalBuilder()
    .setCustomId(`ao|ticket|open|${type}`)
    .setTitle(`${t.label}`.slice(0, 45))
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('details').setLabel(t.ask.slice(0, 45)).setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(5).setMaxLength(1000),
    ));
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'member';

/** Makes the private channel for a new ticket. Returns { item, channel }. */
async function open(ctx, interaction, type) {
  if (!TYPES[type]) throw new UserError('Pick a ticket type.');
  const existing = ctx.tickets.openFor(interaction.user.id);
  if (existing && !(await closeIfGone(ctx, interaction.client, existing))) throw new UserError(`You already have an open ticket: <#${existing.channelId}>. Close it before opening another.`);
  const details = interaction.fields.getTextInputValue('details');
  const guild = interaction.guild;
  const me = guild.members.me;
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageChannels)) throw new UserError('The bot needs the Manage Channels permission to open tickets. Ask an admin.');
  const s = ctx.addons.settings('tickets');
  const item = ctx.tickets.add({ type, discordId: interaction.user.id, discordTag: interaction.user.tag, details, guildId: guild.id });
  require('../features').notifyStaff(ctx, 'tickets', { title: `New ticket #${item.id}`, body: `${interaction.user.tag}: ${String(details).slice(0, 120)}`, url: '/#apps' });
  const view = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: view },
    { id: me.id, allow: [...view, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
    ...staffRoles(ctx).filter((id) => guild.roles.cache.has(id)).map((id) => ({ id, allow: [...view, PermissionFlagsBits.ManageMessages] })),
  ];
  let channel;
  try {
    channel = await guild.channels.create({
      name: `ticket-${item.id}-${slug(interaction.user.username)}`,
      type: ChannelType.GuildText,
      parent: s.categoryId && guild.channels.cache.get(s.categoryId) ? s.categoryId : undefined,
      topic: `${TYPES[type].label} ticket ${item.id} for ${interaction.user.tag}`,
      permissionOverwrites: overwrites,
      reason: `Ticket ${item.id}`,
    });
  } catch (err) {
    item.status = 'failed';
    ctx.tickets.save();
    throw new UserError(`Couldn't make the ticket channel: ${err.message}`);
  }
  item.channelId = channel.id;
  ctx.tickets.save();
  const link = ctx.links.get(interaction.user.id);
  const e = new EmbedBuilder()
    .setColor(COLORS.info)
    .setTitle(`${TYPES[type].emoji} ${TYPES[type].label}: ticket ${item.id}`)
    .setDescription(`${details}`.slice(0, 4000))
    .addFields({ name: 'Opened by', value: `<@${interaction.user.id}>${link ? ` · Roblox: [${link.name}](https://www.roblox.com/users/${link.robloxId}/profile)` : ''}` })
    .setFooter({ text: 'Staff will reply here. Press Close ticket when it is sorted.' });
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`ao|ticket|close|${item.id}`).setLabel('Close ticket').setStyle(ButtonStyle.Danger));
  const pings = staffRoles(ctx).filter((id) => guild.roles.cache.has(id));
  await channel.send({ content: `<@${interaction.user.id}>${pings.length ? ` ${pings.map((id) => `<@&${id}>`).join(' ')}` : ''}`, embeds: [e], components: [row], allowedMentions: { users: [interaction.user.id], roles: pings } }).catch(() => {});
  return { item, channel };
}

/** v52.1: a ticket whose channel was deleted by hand is closed, so the person can open another. Returns true if it was. */
async function closeIfGone(ctx, client, item) {
  if (item.channelId) {
    if (!client || !client.channels) return false;
    try {
      if (await client.channels.fetch(item.channelId)) return false;
    } catch (err) {
      if (err.code !== 10003) return false; // Discord isn't answering, or the bot can't see it: leave it open
    }
  } else if (Date.now() - item.created < 5 * 60_000) return false; // its channel is being made right now
  Object.assign(item, { status: 'closed', closedBy: 'Automatic (the channel was deleted)', closedAt: Date.now() });
  ctx.tickets.save();
  return true;
}

/** Can this member close the ticket? The person who opened it, or staff. */
function canClose(ctx, interaction, item) {
  return interaction.user.id === item.discordId || hasAccess(interaction, staffRoles(ctx));
}

/** A plain-text copy of the ticket chat. */
async function transcript(channel) {
  const all = [];
  let before;
  for (let page = 0; page < 5; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch || !batch.size) break;
    all.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  all.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  return all.map((m) => {
    const when = new Date(m.createdTimestamp).toLocaleString('en-GB');
    const text = [m.content || '', ...m.embeds.map((e) => [e.title, e.description].filter(Boolean).join(': ')), ...[...m.attachments.values()].map((a) => `[file] ${a.url}`)].filter(Boolean).join(' | ');
    return `[${when}] ${m.author ? m.author.tag : 'unknown'}: ${text || '(message text hidden: turn on Message Content Intent)'}`;
  }).join('\n');
}

/** Saves a copy, then deletes the ticket channel. */
async function close(anyCtx, client, item, by) {
  const ctx = require('../servers').scopeCtx(anyCtx, item.guildId); // the server the ticket is in
  if (item.status !== 'open') throw new UserError('That ticket is already closed.');
  const outbox = require('../outbox');
  // v52.2: found first. If Discord isn't answering the ticket stays open, instead of "closed" with its channel left behind for good
  const channel = item.channelId && client ? await client.channels.fetch(item.channelId).catch((err) => {
    if (outbox.notAnswering(err)) throw new UserError("Discord isn't answering right now, so the ticket is still open. Try again in a minute.");
    return null;
  }) : null;
  if (item.status !== 'open') throw new UserError('That ticket is already closed.'); // someone else closed it in that moment
  item.status = 'closed';
  item.closedBy = String(by).slice(0, 80);
  item.closedAt = Date.now();
  ctx.tickets.save();
  const s = ctx.addons.settings('tickets');
  const saveTo = s.transcriptChannelId || ctx.config.logChannelId;
  if (channel) {
    const text = await transcript(channel).catch(() => '');
    const support = require('../plus/support');
    if (support.saveTranscript(support.ticketTranscriptName(item), text)) { // readable on the dashboard (Applications & tickets)
      item.transcript = true;
      ctx.tickets.save();
    }
    if (saveTo) {
      const e = new EmbedBuilder()
        .setColor(COLORS.neutral)
        .setTitle(`${TYPES[item.type] ? TYPES[item.type].emoji : ''} Ticket ${item.id} closed`)
        .addFields(
          { name: 'Type', value: TYPES[item.type] ? TYPES[item.type].label : item.type, inline: true },
          { name: 'Opened by', value: `<@${item.discordId}> (${item.discordTag})`, inline: true },
          { name: 'Closed by', value: item.closedBy, inline: true },
        )
        .setTimestamp();
      await outbox.send(client, 'post', saveTo, { embeds: [e], files: [new AttachmentBuilder(Buffer.from(text || 'No messages.', 'utf8'), { name: `ticket-${item.id}.txt` })] }, { keepMinutes: 1440 });
    }
    await channel.send({ content: `Ticket closed by ${item.closedBy}. This channel will be deleted in 5 seconds.` }).catch(() => {});
    setTimeout(() => Promise.resolve().then(() => channel.delete(`Ticket ${item.id} closed`)).catch((err) => {
      if (outbox.notAnswering(err) && outbox.keep({ kind: 'deletechannel', to: channel.id, why: `Ticket ${item.id} closed` }, 1440)) return;
      console.warn(`[tickets] Couldn't delete the channel for ticket ${item.id}: ${err.message}`);
    }), 5000);
  }
  // "How did we do?" (moderation helpers add-on), not when they closed it themselves
  if (String(by) !== String(item.discordTag)) require('../staffplus/mod').askRating(ctx, client, item).catch(() => {});
  return item;
}

function ticketRow(item) {
  return { id: item.id, type: item.type, typeText: TYPES[item.type] ? TYPES[item.type].label : item.type, discordTag: item.discordTag, details: item.details, status: item.status, channelId: item.channelId, created: item.created, closedBy: item.closedBy, closedAt: item.closedAt, guildId: item.guildId || null, transcript: Boolean(item.transcript) };
}

module.exports = { TicketStore, TYPES, buildModal, open, close, closeIfGone, canClose, transcript, ticketRow, staffRoles };
