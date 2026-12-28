'use strict';

/**
 * Add-on: staff applications.
 * /apply opens a form; answers go to the review channel with Accept / Deny buttons
 * (and to the dashboard). The applicant gets a DM with the result.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { UserError } = require('../errors');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { COLORS } = require('../util');

const STATUS = { pending: 'Waiting for a decision', accepted: 'Accepted', denied: 'Denied' };

class ApplicationStore {
  constructor(file = path.join(DATA_DIR, 'applications.json')) {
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

  list() {
    return [...this.items].sort((a, b) => b.created - a.created);
  }

  /** Throws if this person can't apply right now. */
  checkCanApply(discordId, cooldownDays, now = Date.now()) {
    const mine = this.items.filter((x) => x.discordId === String(discordId));
    if (mine.some((x) => x.status === 'pending')) throw new UserError('You already have an application waiting for a decision.');
    const lastDenied = mine.filter((x) => x.status === 'denied').sort((a, b) => b.decidedAt - a.decidedAt)[0];
    if (lastDenied && cooldownDays && now - lastDenied.decidedAt < cooldownDays * 86_400_000) {
      const again = new Date(lastDenied.decidedAt + cooldownDays * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
      throw new UserError(`You can apply again from ${again}.`);
    }
  }

  add({ discordId, discordTag, robloxId, robloxName, title, answers, guildId = null }) {
    const item = { guildId: guildId ? String(guildId) : null, id: crypto.randomBytes(5).toString('hex'), discordId: String(discordId), discordTag: String(discordTag), robloxId: robloxId ? Number(robloxId) : null, robloxName: robloxName || null, title, answers, status: 'pending', created: Date.now(), decidedBy: null, decidedAt: null, note: '', messageId: null, channelId: null };
    this.items.push(item);
    if (this.items.length > 500) this.items.splice(0, this.items.length - 500);
    this.save();
    return item;
  }
}

/** The form shown by /apply. */
function buildModal(settings) {
  const modal = new ModalBuilder().setCustomId(`ao|apply|submit|${crypto.randomBytes(4).toString('hex')}`).setTitle(settings.title.slice(0, 45) || 'Application');
  settings.questions.slice(0, 5).forEach((q, i) => {
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(`q${i}`).setLabel(q.slice(0, 45)).setStyle(i === 0 && q.length < 25 ? TextInputStyle.Short : TextInputStyle.Paragraph).setRequired(true).setMaxLength(i === 0 && q.length < 25 ? 100 : 1000),
    ));
  });
  return modal;
}

function appEmbed(item) {
  const color = { pending: COLORS.warn, accepted: COLORS.ok, denied: COLORS.danger }[item.status];
  const e = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${item.title}: ${item.robloxName || item.discordTag}`)
    .setDescription(`<@${item.discordId}> (${item.discordTag})${item.robloxId ? ` · [Roblox: ${item.robloxName}](https://www.roblox.com/users/${item.robloxId}/profile)` : ' · not verified with Roblox'}`)
    .setFooter({ text: `Application ${item.id}` })
    .setTimestamp(item.created);
  for (const a of item.answers) e.addFields({ name: a.q.slice(0, 256), value: (a.a || '-').slice(0, 1024) });
  e.addFields({ name: 'Status', value: `${STATUS[item.status]}${item.decidedBy ? ` by ${item.decidedBy}` : ''}${item.note ? `\n${item.note}` : ''}` });
  return e;
}

function appButtons(item) {
  if (item.status !== 'pending') return [];
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ao|apply|accept|${item.id}`).setLabel('Accept').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ao|apply|deny|${item.id}`).setLabel('Deny').setStyle(ButtonStyle.Danger),
  )];
}

/** Saves an application from the submitted form and posts it for review. */
async function submit(ctx, interaction) {
  const s = ctx.addons.settings('applications');
  if (!s.open) throw new UserError('Applications are closed right now.');
  ctx.applications.checkCanApply(interaction.user.id, s.cooldownDays);
  const answers = s.questions.slice(0, 5).map((q, i) => {
    let a = '';
    try {
      a = interaction.fields.getTextInputValue(`q${i}`);
    } catch {
      a = '';
    }
    return { q, a: String(a).slice(0, 1000) };
  });
  const link = ctx.links.get(interaction.user.id);
  const item = ctx.applications.add({ discordId: interaction.user.id, discordTag: interaction.user.tag, robloxId: link ? link.robloxId : null, robloxName: link ? link.name : null, title: s.title, answers, guildId: interaction.guildId });
  require('../features').notifyStaff(ctx, 'applications', { title: 'New staff application', body: `${link ? link.name : interaction.user.tag}: ${s.title}`, url: '/#apps' });
  const channel = s.channelId ? await interaction.client.channels.fetch(s.channelId).catch(() => null) : null;
  if (channel && typeof channel.send === 'function') {
    const msg = await channel.send({ embeds: [appEmbed(item)], components: appButtons(item), allowedMentions: { parse: [] } }).catch(() => null);
    if (msg) {
      item.messageId = msg.id;
      item.channelId = channel.id;
      ctx.applications.save();
    }
  }
  return item;
}

async function decide(anyCtx, client, id, accept, by, note = '') {
  const item = anyCtx.applications.get(id);
  const ctx = require('../servers').scopeCtx(anyCtx, item ? item.guildId : null); // the server it was sent in
  if (!item) throw new UserError('That application no longer exists.');
  if (item.status !== 'pending') throw new UserError(`That application was already ${STATUS[item.status].toLowerCase()}${item.decidedBy ? ` by ${item.decidedBy}` : ''}.`);
  item.status = accept ? 'accepted' : 'denied';
  item.decidedBy = String(by).slice(0, 80);
  item.decidedAt = Date.now();
  item.note = String(note || '').slice(0, 300);
  ctx.applications.save();
  const outbox = require('../outbox');
  const s = ctx.addons.settings('applications');
  // Role for accepted applicants
  if (accept && s.acceptRoleId && client && client.guilds) {
    const guild = client.guilds.cache.get(ctx.config.serverId);
    try {
      const member = guild ? await guild.members.fetch(item.discordId) : null;
      if (member) await member.roles.add(s.acceptRoleId, `${item.title} accepted`);
    } catch (err) {
      // v52.2: Discord isn't answering: they get the role when it is (they used to be accepted without it)
      if (outbox.notAnswering(err)) outbox.keep({ kind: 'role', to: String(item.discordId), guildId: String(guild.id), roleId: String(s.acceptRoleId), why: `${item.title} accepted` }, 1440);
    }
  }
  // Update the review message and tell the applicant
  if (item.channelId && item.messageId && client) {
    const channel = await client.channels.fetch(item.channelId).catch(() => null);
    const msg = channel && channel.messages ? await channel.messages.fetch(item.messageId).catch(() => null) : null;
    if (msg) await msg.edit({ embeds: [appEmbed(item)], components: [] }).catch(() => {});
  }
  const told = await outbox.tell(client, item.discordId, accept
      ? `🎉 Your ${item.title.toLowerCase()} was **accepted**!${item.note ? `\n${item.note}` : ''}\nA manager will be in touch with what happens next.`
      : `Thank you for your ${item.title.toLowerCase()}. Unfortunately it wasn't accepted this time.${item.note ? `\n${item.note}` : ''}${s.cooldownDays ? `\nYou can apply again in ${s.cooldownDays} days.` : ''}`);
  Object.defineProperty(item, 'dmNote', { value: told, enumerable: false, configurable: true }); // v52.2: says whether the DM really went (never saved)
  return item;
}

function appRow(item) {
  return { id: item.id, title: item.title, name: item.robloxName || item.discordTag, robloxId: item.robloxId, discordTag: item.discordTag, answers: item.answers, status: item.status, statusText: STATUS[item.status], decidedBy: item.decidedBy, note: item.note, created: item.created, guildId: item.guildId || null };
}

module.exports = { ApplicationStore, buildModal, submit, decide, appRow, STATUS };
