'use strict';

/** v35 support: bug reports, modmail, ticket transcripts and auto-close. */

const fs = require('node:fs');
const path = require('node:path');
const { ChannelType, PermissionFlagsBits, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const C = require('../staffplus/common');
const { UserError } = require('../errors');
const { DATA_DIR } = require('../listStore');
const { ps } = require('./store');

const { esc, DAY } = C;

// ---------------------------------------------------------------- bug reports

function bugModal() {
  const input = (id, label, style, max, required, placeholder) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required).setPlaceholder(placeholder));
  return new ModalBuilder().setCustomId('ao|bugs|submit|x').setTitle('Report a bug').addComponents(
    input('what', 'What went wrong?', TextInputStyle.Paragraph, 1000, true, 'e.g. The till froze after I paid'),
    input('where', 'Where in the game?', TextInputStyle.Short, 100, false, 'e.g. Kitchen, upstairs till'),
    input('steps', 'How can we make it happen again? (optional)', TextInputStyle.Paragraph, 800, false, '1. Order a latte 2. ...'),
  );
}

const STATUS = { open: '🟡 Open', fixed: '✅ Fixed', closed: '⚪ Closed (not a bug / can\'t fix)' };

function bugEmbed(b) {
  const e = new C.EmbedBuilder()
    .setColor(b.status === 'fixed' ? C.COLORS.ok : b.status === 'closed' ? C.COLORS.neutral : C.COLORS.warn)
    .setTitle(`🐞 Bug #${b.id}`)
    .setDescription(`From <@${b.discordId}>${b.robloxName ? ` (@${esc(b.robloxName)})` : ''}`)
    .addFields({ name: 'What went wrong', value: esc(b.what).slice(0, 1024) })
    .setTimestamp(b.at);
  if (b.where) e.addFields({ name: 'Where', value: esc(b.where).slice(0, 1024), inline: true });
  if (b.steps) e.addFields({ name: 'How to make it happen', value: esc(b.steps).slice(0, 1024) });
  if (b.file) e.setImage(/\.(png|jpe?g|gif|webp)(\?|$)/i.test(b.file) ? b.file : null).addFields({ name: 'File', value: b.file.slice(0, 1024) });
  e.addFields({ name: 'Status', value: `${STATUS[b.status]}${b.decidedBy ? ` by ${esc(b.decidedBy)}` : ''}${b.note ? `\n“${esc(b.note).slice(0, 900)}”` : ''}` });
  return e;
}
const bugButtons = (b) => (b.status === 'open' ? [C.row(C.btn(`ao|bugs|fixed|${b.id}`, 'Fixed', C.ButtonStyle.Success, '✅'), C.btn(`ao|bugs|closed|${b.id}`, 'Close', C.ButtonStyle.Secondary))] : []);

const pendingFiles = new Map(); // discordId -> attachment URL from /bug (until they send the form)

async function submitBug(ctx, client, user, { what, where, steps, file }) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('bugs')) throw new UserError('Bug reports are closed right now.');
  const store = ps(root);
  const recent = store.bugs.filter((b) => b.discordId === String(user.id) && Date.now() - b.at < 60 * 60_000).length;
  if (recent >= 3) throw new UserError("You've sent 3 reports in the last hour. Thank you! Please wait a bit before sending more.");
  const link = C.linkOf(root, user.id);
  const b = {
    id: store.bugs.reduce((m, x) => Math.max(m, x.id), 0) + 1,
    at: Date.now(),
    discordId: String(user.id),
    discordName: String(user.username || user.id),
    robloxName: link ? link.name : null,
    what: String(what || '').trim().slice(0, 1000),
    where: String(where || '').trim().slice(0, 100),
    steps: String(steps || '').trim().slice(0, 800),
    file: file ? String(file).slice(0, 500) : '',
    status: 'open',
  };
  if (b.what.length < 5) throw new UserError('Please say what went wrong.');
  store.bugs.push(b);
  store.save();
  const s = root.addons.settings('bugs');
  const msg = await C.post(client, s.channelId, { embeds: [bugEmbed(b)], components: bugButtons(b) });
  if (msg) {
    b.channelId = msg.channelId || s.channelId;
    b.messageId = msg.id;
    store.save();
  }
  require('../features').notifyStaff(root, 'bugs', { title: 'New bug report', body: `#${b.id}: ${b.what.slice(0, 80)}`, url: '/#bugs' });
  return b;
}

async function decideBug(ctx, client, id, status, { by, note = '' }) {
  const root = C.rootOf(ctx);
  const b = ps(root).bugs.find((x) => x.id === Number(id));
  if (!b) throw new UserError('That report no longer exists.');
  if (!['fixed', 'closed', 'open'].includes(status)) throw new UserError('Unknown status.');
  if (b.status === status) throw new UserError(`Bug #${b.id} is already ${status}.`);
  Object.assign(b, { status, decidedBy: status === 'open' ? null : String(by), decidedAt: Date.now(), note: String(note || '').trim().slice(0, 900) });
  ps(root).save();
  if (b.messageId) await C.editPosted(client, b.channelId, b.messageId, { embeds: [bugEmbed(b)], components: bugButtons(b) });
  let told = false;
  if (status === 'fixed' && root.addons.settings('bugs').dmFixed) {
    told = await C.dm(client, b.discordId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle('✅ Your bug report was fixed').setDescription(`Thanks for reporting bug #${b.id}: “${esc(b.what).slice(0, 300)}”. It's been fixed!${b.note ? `\n\n**From staff:** ${esc(b.note)}` : ''}`)] }, { keep: 1440 });
  }
  return { bug: b, told };
}

// ---------------------------------------------------------------- modmail

/** A DM to the bot. Opens (or continues) a private staff channel for that person. */
async function onDirectMessage(root, client, message) {
  if (!root.addons.enabled('modmail') || !message.author || message.author.bot) return false;
  const s = root.addons.settings('modmail');
  const store = ps(root);
  const uid = message.author.id;
  let thread = store.modmail[uid];
  let channel = thread ? await client.channels.fetch(thread.channelId).catch(() => null) : null;
  if (!channel) {
    const guild = client.guilds.cache.get(String(root.config.serverId));
    if (!guild || !s.categoryId) return false;
    const member = await guild.members.fetch(uid).catch(() => null);
    if (!member) {
      await message.reply('To message the staff team, you need to be in our Discord server.').catch(() => {});
      return true;
    }
    const staffRoles = (s.staffRoleIds && s.staffRoleIds.length ? s.staffRoleIds : [...(root.config.groupModRoleIds || []), ...(root.config.rankingRoleIds || [])]).filter(Boolean);
    channel = await guild.channels.create({
      name: `mail-${message.author.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90) || `mail-${uid}`,
      type: ChannelType.GuildText,
      parent: s.categoryId,
      topic: `Modmail with ${message.author.username} (${uid}). Messages here are sent to them. Start a message with = to keep it staff-only.`,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory] },
        ...staffRoles.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] })),
      ],
    }).catch((err) => {
      console.warn(`[modmail] Couldn't make a channel: ${err.message}`);
      return null;
    });
    if (!channel) return false;
    const link = C.linkOf(root, uid);
    thread = store.modmail[uid] = { channelId: channel.id, guildId: guild.id, opened: Date.now(), last: Date.now() };
    store.save();
    await channel.send({
      content: s.roleId ? `<@&${s.roleId}>` : undefined,
      embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('📬 New modmail').setDescription(`From <@${uid}> (${esc(message.author.username)})${link ? ` · Roblox: @${esc(link.name)}` : ''}\n\nType here to reply. Start with **=** for a note only staff see.`)],
      components: [C.row(C.btn(`ao|modmail|close|${uid}`, 'Close', C.ButtonStyle.Danger))],
      allowedMentions: { roles: s.roleId ? [s.roleId] : [], parse: [] },
    }).catch(() => {});
    await message.reply('📬 Thanks! Your message has been sent to the staff team. They will reply here.').catch(() => {});
  }
  thread.last = Date.now();
  store.save();
  const files = [...(message.attachments ? message.attachments.values() : [])].map((a) => a.url);
  await channel.send({ embeds: [new C.EmbedBuilder().setColor(0x95a5a6).setAuthor({ name: message.author.username }).setDescription((message.content || '(no text)').slice(0, 4000))], content: files.length ? files.join('\n') : undefined }).catch(() => {});
  return true;
}

/** A staff message in a modmail channel: sent to the person (unless it starts with =). */
async function onStaffReply(root, client, message) {
  if (!root.addons.enabled('modmail') || !message.author || message.author.bot || !message.guildId) return false;
  const store = ps(root);
  const entry = Object.entries(store.modmail).find(([, t]) => t.channelId === message.channelId);
  if (!entry) return false;
  const text = String(message.content || '');
  if (text.startsWith('=')) return true; // staff-only note
  const [uid] = entry;
  const files = [...(message.attachments ? message.attachments.values() : [])].map((a) => a.url);
  const s = root.addons.settings('modmail');
  const sent = await C.dm(client, uid, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setAuthor({ name: s.anonymous ? 'Staff team' : `${message.member && message.member.displayName ? message.member.displayName : message.author.username} (staff)` }).setDescription((text || '(file)').slice(0, 4000))], content: files.length ? files.join('\n') : undefined });
  await message.react(sent ? '✅' : '❌').catch(() => {});
  if (!sent) await message.reply("Couldn't DM them (their DMs are off, or they left the server).").catch(() => {});
  entry[1].last = Date.now();
  store.save();
  return true;
}

async function closeModmail(root, client, uid, by) {
  const store = ps(root);
  const t = store.modmail[uid];
  if (!t) throw new UserError('That modmail is already closed.');
  const channel = await client.channels.fetch(t.channelId).catch(() => null);
  delete store.modmail[uid];
  store.save();
  await C.dm(client, uid, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.neutral).setTitle('📬 Conversation closed').setDescription('The staff team closed this conversation. Send another message any time if you need us again.')] });
  if (channel) {
    const { transcript } = require('../addons/tickets');
    const text = await transcript(channel).catch(() => '');
    saveTranscript(`modmail-${uid}-${Date.now()}`, text);
    await channel.send({ content: `Closed by ${by}. This channel will be deleted in 5 seconds.` }).catch(() => {});
    setTimeout(() => Promise.resolve().then(() => channel.delete('Modmail closed')).catch(() => {}), 5000);
  }
  return true;
}

// ---------------------------------------------------------------- ticket transcripts + auto-close

const TRANSCRIPT_DIR = () => path.join(DATA_DIR, 'transcripts');
const safeName = (name) => String(name).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);

function saveTranscript(name, text) {
  try {
    fs.mkdirSync(TRANSCRIPT_DIR(), { recursive: true });
    fs.writeFileSync(path.join(TRANSCRIPT_DIR(), `${safeName(name)}.txt`), String(text || 'No messages.'), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}
function readTranscript(name) {
  try {
    return fs.readFileSync(path.join(TRANSCRIPT_DIR(), `${safeName(name)}.txt`), 'utf8');
  } catch {
    return null;
  }
}
const ticketTranscriptName = (item) => `ticket-${item.guildId || 'main'}-${item.id}`;

const snowflakeTime = (id) => {
  try {
    return Number((BigInt(id) >> 22n) + 1420070400000n);
  } catch {
    return 0;
  }
};

/** Warns, then closes, tickets nobody has written in for a while. */
async function autoCloseTickets(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('tickets') || !ctx.tickets) return 0;
  const days = Number(ctx.addons.settings('tickets').autoCloseDays) || 0;
  if (!days) return 0;
  let closed = 0;
  for (const item of ctx.tickets.items.filter((x) => x.status === 'open' && x.channelId)) {
    const channel = await client.channels.fetch(item.channelId).catch(() => null);
    if (!channel) continue;
    const last = channel.lastMessageId ? snowflakeTime(channel.lastMessageId) : item.created;
    if (item.autoWarned && now - item.autoWarned >= DAY && last <= item.autoWarned + 60_000) {
      await require('../addons/tickets').close(ctx, client, item, 'Automatic (no reply)').then(() => { closed += 1; }, () => {});
      continue;
    }
    if (item.autoWarned && last > item.autoWarned + 60_000) {
      delete item.autoWarned; // someone replied
      ctx.tickets.save();
    }
    if (!item.autoWarned && now - last >= days * DAY) {
      await channel.send({ content: `<@${item.discordId}> this ticket has been quiet for ${days} day${days === 1 ? '' : 's'}. It will close by itself in 24 hours unless someone replies.`, allowedMentions: { users: [item.discordId] } }).catch(() => {});
      item.autoWarned = now;
      ctx.tickets.save();
    }
  }
  return closed;
}

module.exports = { bugModal, bugEmbed, submitBug, decideBug, pendingFiles, STATUS, onDirectMessage, onStaffReply, closeModmail, saveTranscript, readTranscript, ticketTranscriptName, autoCloseTickets, snowflakeTime };
