'use strict';

/**
 * Ban appeals: members appeal in Discord (/appeal or the panel buttons). Each appeal goes to a
 * staff channel with Accept / Deny buttons, and to the staff website's Ban appeals page.
 * A decision in either place updates the other, unbans (if switched on) and DMs the person.
 */

const { MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const C = require('../staffplus/common');
const { UserError } = require('../errors');
const { hasAccess, postLog, buildLogEmbed } = require('../util');
const { ms } = require('./store');

const { esc, DAY } = C;

const TYPES = {
  game: { label: 'Game ban', perm: 'gameban', setting: 'allowGame', emoji: '🎮' },
  group: { label: 'Group ban', perm: 'groupban', setting: 'allowGroup', emoji: '👥' },
  discord: { label: 'Discord server ban', perm: 'discordtools', setting: 'allowDiscord', emoji: '💬' },
};

const list = (ctx) => {
  const s = ms(ctx);
  if (!Array.isArray(s.appeals)) s.appeals = [];
  return s.appeals;
};
const find = (ctx, id) => list(ctx).find((a) => a.id === Number(id));
const allowedTypes = (ctx) => Object.keys(TYPES).filter((t) => C.settings(ctx, 'appeals')[TYPES[t].setting]);

/** Our Discord servers (guild objects) where this user is banned. */
async function discordBans(ctx, client, userId) {
  const { ourServerIds } = require('../servers');
  const out = [];
  for (const id of ourServerIds(C.rootOf(ctx))) {
    const guild = client && client.guilds && client.guilds.cache.get(String(id));
    if (!guild) continue;
    const ban = await guild.bans.fetch(String(userId)).catch(() => null);
    if (ban) out.push(guild);
  }
  return out;
}

/** Checks someone may appeal this ban type now. Returns who they are. Throws UserError if not. */
async function canAppeal(ctx, client, user, type) {
  if (!C.on(ctx, 'appeals')) throw new UserError('Ban appeals are closed right now.');
  if (!TYPES[type] || !allowedTypes(ctx).includes(type)) throw new UserError("You can't appeal that kind of ban here.");
  const s = C.settings(ctx, 'appeals');
  const mine = list(ctx).filter((a) => a.discordId === String(user.id) && a.type === type);
  if (mine.some((a) => a.status === 'open')) throw new UserError('You already have an appeal waiting for this ban. Staff will DM you when they decide.');
  const denied = mine.filter((a) => a.status === 'denied').sort((a, b) => b.decidedAt - a.decidedAt)[0];
  const wait = (Number(s.cooldownDays) || 0) * DAY;
  if (denied && Date.now() - denied.decidedAt < wait) {
    const when = Math.floor((denied.decidedAt + wait) / 1000);
    throw new UserError(`Your last appeal was denied. You can appeal again <t:${when}:R> (<t:${when}:f>).`);
  }
  const root = C.rootOf(ctx);
  if (type === 'discord') {
    const guilds = await discordBans(ctx, client, user.id);
    if (!guilds.length) throw new UserError("You aren't banned from any of our Discord servers.");
    return { robloxId: null, robloxName: null };
  }
  const link = C.mustLink(root, user.id);
  try {
    if (type === 'game') {
      if (root.cloud && root.cloud.configured) {
        const r = await root.cloud.getRestriction(link.robloxId);
        if (!r.banned) throw new UserError(`@${link.name} isn't banned from the game.`);
      }
    } else if (!(await root.roblox.getBan(link.robloxId))) {
      throw new UserError(`@${link.name} isn't banned from the group.`);
    }
  } catch (err) {
    if (err instanceof UserError) throw err;
    // Roblox didn't answer: let them appeal anyway, staff will check.
  }
  return { robloxId: link.robloxId, robloxName: link.name };
}

function modalFor(type) {
  const input = (id, label, style, max, required, placeholder) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required).setPlaceholder(placeholder));
  return new ModalBuilder()
    .setCustomId(`ao|appeals|submit|${type}`)
    .setTitle(`Appeal: ${TYPES[type].label}`)
    .addComponents(
      input('reason', 'What were you banned for?', TextInputStyle.Paragraph, 400, true, 'In your own words'),
      input('why', 'Why should we unban you?', TextInputStyle.Paragraph, 1500, true, 'What happened, and what will you do differently?'),
      input('extra', 'Anything else? (optional)', TextInputStyle.Paragraph, 500, false, 'Proof, who was there, etc.'),
    );
}

function appealEmbed(a) {
  const t = TYPES[a.type];
  const color = a.status === 'accepted' ? C.COLORS.ok : a.status === 'denied' ? C.COLORS.danger : C.COLORS.warn;
  const who = a.robloxName ? `[@${esc(a.robloxName)}](https://www.roblox.com/users/${a.robloxId}/profile) · <@${a.discordId}>` : `<@${a.discordId}> (${esc(a.discordName)})`;
  const e = new C.EmbedBuilder()
    .setColor(color)
    .setTitle(`${t.emoji} Ban appeal #${a.id}: ${t.label}`)
    .setDescription(who)
    .addFields(
      { name: 'What they were banned for', value: esc(a.reason).slice(0, 1024) || '-' },
      { name: 'Why they should be unbanned', value: esc(a.why).slice(0, 1024) || '-' },
    )
    .setTimestamp(a.at);
  if (a.extra) e.addFields({ name: 'Anything else', value: esc(a.extra).slice(0, 1024) });
  if (a.status !== 'open') {
    e.addFields({ name: a.status === 'accepted' ? '✅ Accepted' : '❌ Denied', value: `by ${esc(a.decidedBy)} <t:${Math.floor(a.decidedAt / 1000)}:R>${a.unbanned ? ' · unbanned' : ''}${a.note ? `\nMessage to them: “${esc(a.note).slice(0, 900)}”` : ''}` });
  }
  return e;
}
const buttonsFor = (a) => (a.status === 'open'
  ? [C.row(C.btn(`ao|appeals|accept|${a.id}`, 'Accept', C.ButtonStyle.Success, '✅'), C.btn(`ao|appeals|deny|${a.id}`, 'Deny', C.ButtonStyle.Danger, '❌'))]
  : []);

/** Saves a new appeal and tells staff. */
async function submitAppeal(ctx, client, user, type, { reason, why, extra }) {
  const who = await canAppeal(ctx, client, user, type);
  const all = list(ctx);
  const a = {
    id: all.reduce((m, x) => Math.max(m, x.id), 0) + 1,
    type,
    discordId: String(user.id),
    discordName: String(user.username || user.tag || user.id),
    robloxId: who.robloxId,
    robloxName: who.robloxName,
    reason: String(reason || '').trim().slice(0, 400),
    why: String(why || '').trim().slice(0, 1500),
    extra: String(extra || '').trim().slice(0, 500),
    at: Date.now(),
    status: 'open',
  };
  if (a.why.length < 10) throw new UserError('Please say a bit more about why you should be unbanned.');
  all.push(a);
  if (all.length > 3000) all.splice(0, all.length - 3000);
  const store = ms(ctx);
  store.save();
  const s = C.settings(ctx, 'appeals');
  const msg = await C.post(client, s.channelId, {
    content: s.roleId ? `<@&${s.roleId}> new ban appeal` : undefined,
    embeds: [appealEmbed(a)],
    components: buttonsFor(a),
    allowedMentions: { roles: s.roleId ? [s.roleId] : [], parse: [] },
  });
  if (msg) {
    a.channelId = msg.channelId || s.channelId;
    a.messageId = msg.id;
    store.save();
  }
  require('../features').notifyStaff(C.rootOf(ctx), 'appeals', { title: 'New ban appeal', body: `#${a.id} ${TYPES[type].label}: ${a.robloxName ? `@${a.robloxName}` : a.discordName}`, url: '/#appeals' });
  return a;
}

/** Lifts the ban. Returns what was done. */
async function liftBan(ctx, client, a) {
  const root = C.rootOf(ctx);
  if (a.type === 'game') {
    if (!root.cloud || !root.cloud.configured) throw new UserError('The game API key is not set up, so the bot cannot unban from the game.');
    const r = await root.cloud.getRestriction(a.robloxId);
    if (!r.banned) return 'They were already unbanned from the game.';
    await root.cloud.setRestriction(a.robloxId, { active: false });
    return 'Unbanned from the game.';
  }
  if (a.type === 'group') {
    let already = false;
    try {
      await root.roblox.unban(a.robloxId);
    } catch (err) {
      // v52.1: already unbanned (this used to stop the appeal being accepted)
      if (err.status !== 400 && err.status !== 404) throw err;
      if (await root.roblox.getBan(a.robloxId)) throw err;
      already = true;
    }
    if (root.tempBans) root.tempBans.remove(a.robloxId);
    return already ? 'They were already unbanned from the group.' : 'Unbanned from the group.';
  }
  const guilds = await discordBans(ctx, client, a.discordId);
  for (const g of guilds) await g.bans.remove(a.discordId, `Ban appeal #${a.id} accepted`);
  return guilds.length ? `Unbanned from ${guilds.length === 1 ? guilds[0].name : `${guilds.length} Discord servers`}.` : 'They were already unbanned from Discord.';
}

/** Accepts or denies an appeal (from Discord or the staff website). */
async function decideAppeal(ctx, client, id, accept, { by, note = '' }) {
  const a = find(ctx, id);
  if (!a) throw new UserError('That appeal no longer exists.');
  if (a.status !== 'open') throw new UserError(`Appeal #${a.id} was already ${a.status} by ${a.decidedBy}.`);
  if (a.deciding) throw new UserError('Someone is deciding this appeal right now.');
  const s = C.settings(ctx, 'appeals');
  if (accept && s.autoUnban && require('./guard').isPanic(C.rootOf(ctx))) throw new UserError('The panic button is on: unbans are paused. Try again when it is off.');
  let done = '';
  a.deciding = true;
  try {
    if (accept && s.autoUnban) done = await liftBan(ctx, client, a);
  } finally {
    delete a.deciding;
  }
  Object.assign(a, { status: accept ? 'accepted' : 'denied', decidedBy: String(by), decidedAt: Date.now(), note: String(note || '').trim().slice(0, 900), unbanned: Boolean(accept && s.autoUnban) });
  ms(ctx).save();
  if (a.messageId) await C.editPosted(client, a.channelId, a.messageId, { content: '', embeds: [appealEmbed(a)], components: [] });
  const t = TYPES[a.type];
  const told = await C.dm(client, a.discordId, {
    embeds: [new C.EmbedBuilder()
      .setColor(accept ? C.COLORS.ok : C.COLORS.danger)
      .setTitle(accept ? '✅ Your ban appeal was accepted' : '❌ Your ban appeal was denied')
      .setDescription(`${t.label} appeal #${a.id}.${accept ? (a.unbanned ? ' You have been unbanned. Welcome back!' : ' A staff member will unban you shortly.') : (Number(s.cooldownDays) ? ` You can appeal again in ${s.cooldownDays} days.` : '')}${a.note ? `\n\n**Message from staff:** ${esc(a.note)}` : ''}`)],
  });
  const root = C.rootOf(ctx);
  await postLog(client, root.config, buildLogEmbed({
    action: accept ? 'Ban appeal accepted' : 'Ban appeal denied',
    target: a.robloxName ? `@${a.robloxName} (${a.robloxId})` : `${a.discordName} (Discord ${a.discordId})`,
    by: String(by),
    reason: a.note || undefined,
    details: `#${a.id} ${t.label}${done ? ` · ${done}` : ''}`,
    color: accept ? C.COLORS.ok : C.COLORS.danger,
  })).catch(() => {});
  return { appeal: a, done, told };
}

/** Keeps the "Appeal a ban" panel message in its channel. */
async function ensurePanel(ctx, client) {
  if (!C.on(ctx, 'appeals')) return null;
  const s = C.settings(ctx, 'appeals');
  if (!s.panelChannelId) return null;
  const types = allowedTypes(ctx);
  if (!types.length) return null;
  const store = ms(ctx);
  const key = types.join(',');
  const b = store.boards.appealPanel || {};
  if (b.messageId && b.channelId === s.panelChannelId && b.types === key) {
    const still = await C.editPosted(client, b.channelId, b.messageId, panelPayload(types));
    if (still || still === null) return b.messageId; // null = Discord isn't answering (v52.2: that used to post a second panel)
  }
  const msg = await C.post(client, s.panelChannelId, panelPayload(types));
  if (!msg) return null;
  if (b.messageId && b.channelId) {
    const ch = await client.channels.fetch(String(b.channelId)).catch(() => null);
    const old = ch && ch.messages ? await ch.messages.fetch(String(b.messageId)).catch(() => null) : null;
    if (old) await old.delete().catch(() => {});
  }
  store.boards.appealPanel = { channelId: s.panelChannelId, messageId: msg.id, types: key };
  store.save();
  return msg.id;
}
function panelPayload(types) {
  return {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('⚖️ Appeal a ban').setDescription('Think your ban was a mistake, or ready for a second chance? Press the button for the ban you want to appeal and fill in the form. Staff will DM you their answer.\n\nFor game and group bans, link your Roblox account first with `/verify`.')],
    components: [C.row(...types.map((t) => C.btn(`ao|appeals|start|${t}`, TYPES[t].label, C.ButtonStyle.Primary, TYPES[t].emoji)))],
  };
}

const isStaff = (interaction, ctx) => hasAccess(interaction, [...(C.rootOf(ctx).config.groupModRoleIds || [])]);

/** Buttons and forms (ao|appeals|...). */
async function handle(interaction, ctx, action, id, reply) {
  if (action === 'start') {
    await canAppeal(ctx, interaction.client, interaction.user, id);
    return interaction.showModal(modalFor(id));
  }
  if (action === 'submit') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const f = (k) => { try { return interaction.fields.getTextInputValue(k); } catch { return ''; } };
    const a = await submitAppeal(ctx, interaction.client, interaction.user, id, { reason: f('reason'), why: f('why'), extra: f('extra') });
    return interaction.editReply({ content: `✅ Appeal #${a.id} sent. Staff will look at it and DM you their answer, so keep your DMs open.` });
  }
  if (action === 'accept' || action === 'deny') {
    if (!interaction.guildId || !isStaff(interaction, ctx)) throw new UserError('Only moderators can decide appeals.');
    const a = find(ctx, id);
    if (!a || a.status !== 'open') throw new UserError(a ? `Appeal #${a.id} was already ${a.status} by ${a.decidedBy}.` : 'That appeal no longer exists.');
    const modal = new ModalBuilder().setCustomId(`ao|appeals|decide|${a.id}.${action === 'accept' ? 'a' : 'd'}`).setTitle(`${action === 'accept' ? 'Accept' : 'Deny'} appeal #${a.id}`);
    modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('note').setLabel('Message to them (optional)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(900).setPlaceholder(action === 'accept' ? 'e.g. Welcome back, please read the rules again.' : 'e.g. The ban was for exploiting. Try again in 2 weeks.')));
    return interaction.showModal(modal);
  }
  if (action === 'decide') {
    if (!interaction.guildId || !isStaff(interaction, ctx)) throw new UserError('Only moderators can decide appeals.');
    const [appealId, which] = id.split('.');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let note = '';
    try { note = interaction.fields.getTextInputValue('note'); } catch { note = ''; }
    const r = await decideAppeal(ctx, interaction.client, appealId, which === 'a', { by: interaction.user.username, note });
    return interaction.editReply({ content: `${which === 'a' ? '✅ Accepted' : '❌ Denied'} appeal #${r.appeal.id}.${r.done ? ` ${r.done}` : ''}${r.told ? ' They were sent a DM.' : " They couldn't be DMed (their DMs are off)."}` });
  }
  return reply('That button is out of date.');
}

/** For the staff website. */
function forAccount(ctx, can) {
  const row = (a) => ({ ...a, label: TYPES[a.type].label, canDecide: can(TYPES[a.type].perm) });
  const all = list(ctx).slice().reverse();
  return {
    open: all.filter((a) => a.status === 'open').map(row),
    recent: all.filter((a) => a.status !== 'open').slice(0, 40).map(row),
  };
}

module.exports = { TYPES, canAppeal, submitAppeal, decideAppeal, ensurePanel, handle, forAccount, appealEmbed, modalFor, list };
