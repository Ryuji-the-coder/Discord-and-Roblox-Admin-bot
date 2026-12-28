'use strict';

/** Sticky messages, FAQ answers, starboard, chat levels, spam guard, question of the day, reminders, channel hours and Discord logs. */

const { UserError } = require('../errors');
const C = require('../staffplus/common');
const { ms, newId } = require('./store');
const { isStaffMember } = require('../extras/safety');

const { esc, DAY } = C;

// ---------------------------------------------------------------- sticky messages

const stickyTimers = new Map();

async function setSticky(ctx, channel, text, by) {
  const t = String(text || '').replace(/\\n/g, '\n').trim().slice(0, 1500);
  if (!t) throw new UserError('Write the message to keep at the bottom.');
  const store = ms(ctx);
  const old = store.stickies[channel.id];
  if (old && old.messageId) await channel.messages.fetch(old.messageId).then((m) => m.delete()).catch(() => {});
  const msg = await channel.send({ embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setDescription(`📌 ${t}`)], allowedMentions: { parse: [] } });
  store.stickies[channel.id] = { text: t, messageId: msg.id, by: String(by) };
  store.save();
  return store.stickies[channel.id];
}

async function removeSticky(ctx, channel) {
  const store = ms(ctx);
  const old = store.stickies[channel.id];
  if (!old) throw new UserError('This channel has no sticky message.');
  if (old.messageId) await channel.messages.fetch(old.messageId).then((m) => m.delete()).catch(() => {});
  delete store.stickies[channel.id];
  store.save();
}

/** After someone posts, the sticky message moves back to the bottom (at most every 8 seconds). */
function bumpSticky(ctx, message, delay = 8000) {
  const store = ms(ctx);
  const st = store.stickies[message.channelId];
  if (!st || (message.author && message.author.bot && message.id === st.messageId)) return false;
  if (stickyTimers.has(message.channelId)) return false;
  stickyTimers.set(message.channelId, setTimeout(async () => {
    stickyTimers.delete(message.channelId);
    const now = ms(ctx).stickies[message.channelId];
    if (!now) return;
    const ch = message.channel;
    if (now.messageId) await ch.messages.fetch(now.messageId).then((m) => m.delete()).catch(() => {});
    const msg = await ch.send({ embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setDescription(`📌 ${now.text}`)], allowedMentions: { parse: [] } }).catch(() => null);
    if (msg) {
      now.messageId = msg.id;
      ms(ctx).save();
    }
  }, delay));
  return true;
}

// ---------------------------------------------------------------- FAQ answers

/** "apply, application | You can apply with /apply!" -> [{ words: [...], answer }] */
function parseFaq(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const [q, ...rest] = raw.split('|');
    const answer = rest.join('|').trim();
    const words = String(q || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
    if (words.length && answer) out.push({ words, answer: answer.replace(/\\n/g, '\n').slice(0, 1500) });
  }
  return out;
}

const faqCooldown = new Map();
async function answerFaq(ctx, message) {
  if (!ctx.addons.enabled('faq') || !message.content) return null;
  const s = ctx.addons.settings('faq');
  if (s.channelIds && s.channelIds.length && !s.channelIds.includes(message.channelId)) return null;
  const text = message.content.toLowerCase();
  if (!/\?|how|where|when|what|can i|do i|is there/.test(text)) return null; // only questions
  const hit = parseFaq(s.answers).find((f) => f.words.some((w) => w.split('+').every((part) => text.includes(part.trim()))));
  if (!hit) return null;
  const key = `${message.channelId}:${hit.answer.slice(0, 40)}`;
  if (Date.now() - (faqCooldown.get(key) || 0) < 10 * 60_000) return null;
  faqCooldown.set(key, Date.now());
  await message.reply({ embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setDescription(`💡 ${hit.answer}`).setFooter({ text: 'Automatic answer' })], allowedMentions: { repliedUser: false, parse: [] } }).catch(() => {});
  return hit.answer;
}

// ---------------------------------------------------------------- starboard

async function onReaction(ctx, client, reaction) {
  if (!ctx.addons.enabled('starboard')) return null;
  const s = ctx.addons.settings('starboard');
  if (reaction.partial) await reaction.fetch().catch(() => null);
  const emoji = reaction.emoji && (reaction.emoji.name || '');
  if (emoji !== (s.emoji || '⭐')) return null;
  const msg = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!msg || msg.channelId === s.channelId || (msg.author && msg.author.bot)) return null;
  const count = reaction.count || 0;
  if (count < s.needed) return null;
  const store = ms(ctx);
  const e = new C.EmbedBuilder().setColor(0xf1c40f).setAuthor({ name: msg.member ? msg.member.displayName : msg.author.username, iconURL: (msg.author.displayAvatarURL && msg.author.displayAvatarURL()) || undefined }).setDescription(`${msg.content ? msg.content.slice(0, 3500) : ''}\n\n[Jump to the message](${msg.url})`).setTimestamp(msg.createdTimestamp);
  const img = msg.attachments && msg.attachments.find ? msg.attachments.find((a) => /^image\//.test(a.contentType || '')) : null;
  if (img) e.setImage(img.url);
  const content = `${s.emoji || '⭐'} **${count}** · <#${msg.channelId}>`;
  const existing = store.starboard[msg.id];
  if (existing) {
    await C.editPosted(client, s.channelId, existing, { content, embeds: [e] });
    return 'updated';
  }
  const posted = await C.post(client, s.channelId, { content, embeds: [e] });
  if (posted) {
    store.starboard[msg.id] = posted.id;
    store.save();
  }
  return 'posted';
}

// ---------------------------------------------------------------- chat levels

const levelFor = (xp) => Math.floor(Math.sqrt(xp / 50)); // level 1 at 50 XP, 5 at 1250, 10 at 5000, 20 at 20000
const xpFor = (level) => level * level * 50;

/** Gives XP for a message (once a minute per person). Returns the new level if they levelled up. */
async function addXp(ctx, client, message, now = Date.now()) {
  if (!ctx.addons.enabled('levels') || !message.guild || (message.author && message.author.bot)) return null;
  const s = ctx.addons.settings('levels');
  if (s.noXpChannelIds && s.noXpChannelIds.includes(message.channelId)) return null;
  const store = ms(ctx);
  const g = (store.levels[message.guild.id] = store.levels[message.guild.id] || {});
  const u = (g[message.author.id] = g[message.author.id] || { xp: 0, level: 0, last: 0 });
  if (now - u.last < 60_000) return null;
  u.last = now;
  u.xp += 15 + Math.floor(Math.random() * 11);
  const level = levelFor(u.xp);
  if (level <= u.level) {
    store.save();
    return null;
  }
  u.level = level;
  store.save();
  // Role rewards: "5: Regular"
  const rewards = String(s.rewards || '').split('\n').map((l) => l.match(/^\s*(\d+)\s*[:=-]\s*(.+?)\s*$/)).filter(Boolean).map((m) => ({ level: Number(m[1]), role: m[2].replace(/^@/, '') }));
  const given = [];
  for (const r of rewards.filter((x) => x.level <= level)) {
    const role = message.guild.roles.cache.find((x) => x.name.toLowerCase() === r.role.toLowerCase() || x.id === r.role);
    if (role && message.member && !message.member.roles.cache.has(role.id)) {
      await message.member.roles.add(role.id, `Chat level ${r.level}`).catch(() => {});
      if (r.level === level) given.push(role.name);
    }
  }
  if (s.announce) {
    const text = `🎉 <@${message.author.id}> reached **level ${level}**!${given.length ? ` You got the **${given.map(esc).join(', ')}** role.` : ''}`;
    if (s.channelId) await C.post(client, s.channelId, { content: text, allowedMentions: { users: [message.author.id], parse: [] } });
    else await message.channel.send({ content: text, allowedMentions: { users: [message.author.id], parse: [] } }).catch(() => {});
  }
  return level;
}

function levelBoard(ctx, guildId) {
  return Object.entries(ms(ctx).levels[guildId] || {}).map(([id, u]) => ({ id, ...u })).sort((a, b) => b.xp - a.xp).slice(0, 10);
}

// ---------------------------------------------------------------- spam guard

const recent = new Map(); // `${guild}:${user}` -> [{ at, text, channelId, id }]

async function checkSpam(ctx, client, message, now = Date.now()) {
  if (!ctx.addons.enabled('spamguard') || !message.guild || (message.author && message.author.bot)) return null;
  if (isStaffMember(message.member, ctx.config)) return null;
  const s = ctx.addons.settings('spamguard');
  const key = `${message.guild.id}:${message.author.id}`;
  const list = (recent.get(key) || []).filter((x) => now - x.at < 30_000);
  const text = String(message.content || '').trim().toLowerCase();
  list.push({ at: now, text, channelId: message.channelId, msg: message });
  recent.set(key, list);
  const mentions = (message.mentions && message.mentions.users ? message.mentions.users.size : 0) + (message.mentions && message.mentions.roles ? message.mentions.roles.size : 0);
  let why = null;
  if (s.maxMentions > 0 && mentions >= s.maxMentions) why = `${mentions} mentions in one message`;
  else if (s.repeats > 0 && text.length >= 3 && list.filter((x) => x.text === text).length >= s.repeats) why = 'the same message over and over';
  else if (s.flood > 0 && list.filter((x) => now - x.at < 10_000).length >= s.flood) why = 'too many messages too quickly';
  if (!why) return null;
  recent.delete(key);
  for (const x of list.slice(-10)) await x.msg.delete().catch(() => {});
  let timedOut = false;
  if (s.timeoutMinutes > 0 && message.member && typeof message.member.timeout === 'function') timedOut = await message.member.timeout(s.timeoutMinutes * 60_000, `Spam guard: ${why}`).then(() => true, () => false);
  await C.post(client, s.alertChannelId || ctx.config.logChannelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle('🚫 Spam removed').setDescription(`**From:** <@${message.author.id}>\n**Where:** <#${message.channelId}>\n**Why:** ${why}${timedOut ? `\n**Timed out:** ${s.timeoutMinutes} minutes` : ''}`).setTimestamp()] });
  return { why, timedOut };
}

// ---------------------------------------------------------------- question of the day

async function postQotd(ctx, client, now = Date.now(), force = false) {
  if (!ctx.addons.enabled('qotd')) return null;
  const s = ctx.addons.settings('qotd');
  const t = C.londonParts(now);
  const gid = ctx.guildId || ctx.config.serverId;
  if (!force && (t.time < s.time || !ms(ctx).once(`qotd:${gid}:${t.date}`))) return null;
  const questions = String(s.questions || '').split('\n').map((q) => q.trim()).filter(Boolean);
  if (!questions.length) return null;
  const store = ms(ctx);
  const unasked = questions.filter((q) => !store.qotd.asked.includes(`${gid}:${q}`));
  const pool = unasked.length ? unasked : questions;
  if (!unasked.length) store.qotd.asked = store.qotd.asked.filter((k) => !k.startsWith(`${gid}:`)); // all asked: start again
  const q = pool[Math.floor(Math.random() * pool.length)];
  store.qotd.asked.push(`${gid}:${q}`);
  store.save();
  const msg = await C.post(client, s.channelId, { content: s.roleId ? `<@&${s.roleId}>` : undefined, embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('☕ Question of the day').setDescription(esc(q))], allowedMentions: { roles: s.roleId ? [s.roleId] : [], parse: [] } }, { keep: 360 });
  if (msg && s.thread && typeof msg.startThread === 'function') await msg.startThread({ name: `Answers ${t.d}/${t.m}`, autoArchiveDuration: 1440 }).catch(() => {});
  return q;
}

// ---------------------------------------------------------------- reminders

function addReminder(ctx, { userId, text, inMs }) {
  const t = String(text || '').trim().slice(0, 500);
  if (!t) throw new UserError('What should I remind you about?');
  const mine = ms(ctx).reminders.filter((r) => r.userId === String(userId) && !r.done);
  if (mine.length >= 25) throw new UserError('You can have up to 25 reminders at once.');
  const r = { id: newId(), userId: String(userId), text: t, at: Date.now() + inMs, done: false };
  ms(ctx).reminders.push(r);
  ms(ctx).save();
  return r;
}

async function sendReminders(ctx, client, now = Date.now()) {
  let n = 0;
  for (const r of ms(ctx).reminders) {
    if (r.done || r.at > now) continue;
    r.done = true;
    await C.dm(client, r.userId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('⏰ Reminder').setDescription(esc(r.text))] }, { keep: 1440 });
    n += 1;
  }
  if (n) ms(ctx).save();
  return n;
}

// ---------------------------------------------------------------- channel opening hours

function addHours(ctx, { guildId, channelId, open, close, days }) {
  const ok = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  if (!ok(open) || !ok(close)) throw new UserError('Times look like 18:00 (UK time).');
  if (open === close) throw new UserError('Opening and closing times must be different.');
  const list = ms(ctx).hours.filter((h) => h.channelId !== String(channelId));
  const h = { id: newId(), guildId: String(guildId), channelId: String(channelId), open, close, days: days && days.length ? days : [0, 1, 2, 3, 4, 5, 6], state: null };
  list.push(h);
  ms(ctx).hours = list;
  ms(ctx).save();
  return h;
}

function shouldBeOpen(h, now = Date.now()) {
  const t = C.londonParts(now);
  const yesterday = C.londonParts(now - DAY).dow;
  if (h.open < h.close) return h.days.includes(t.dow) && t.time >= h.open && t.time < h.close;
  // past midnight, e.g. 20:00 to 02:00
  return (h.days.includes(t.dow) && t.time >= h.open) || (h.days.includes(yesterday) && t.time < h.close);
}

async function applyHours(ctx, client, now = Date.now()) {
  const changed = [];
  for (const h of ms(ctx).hours) {
    const open = shouldBeOpen(h, now);
    const state = open ? 'open' : 'closed';
    if (h.state === state) continue;
    const ch = client && client.channels ? await client.channels.fetch(h.channelId).catch(() => null) : null;
    if (!ch || !ch.permissionOverwrites) continue;
    const ok = await ch.permissionOverwrites.edit(ch.guild.roles.everyone, { SendMessages: open ? null : false }, { reason: `Channel hours: ${state}` }).then(() => true, () => false);
    if (!ok) continue;
    h.state = state;
    changed.push({ channelId: h.channelId, state });
    await require('../outbox').send(client, 'post', h.channelId, { embeds: [new C.EmbedBuilder().setColor(open ? C.COLORS.ok : C.COLORS.neutral).setDescription(open ? `🔓 This channel is open until ${h.close}.` : `🔒 This channel is closed. It opens again at ${h.open} (UK time).`)] }, { keepMinutes: 30 });
  }
  if (changed.length) ms(ctx).save();
  return changed;
}

// ---------------------------------------------------------------- Discord logs

function logTo(ctx, kind) {
  if (!ctx.addons.enabled('discordlogs')) return null;
  const s = ctx.addons.settings('discordlogs');
  if (!s[kind]) return null;
  return s.channelId || null;
}

async function logEvent(ctx, client, kind, title, lines, color = C.COLORS.neutral) {
  const channelId = logTo(ctx, kind);
  if (!channelId) return false;
  const e = new C.EmbedBuilder().setColor(color).setTitle(title.slice(0, 250)).setDescription(lines.filter(Boolean).join('\n').slice(0, 4000)).setTimestamp();
  return Boolean(await C.post(client, channelId, { embeds: [e] }));
}

function installLogEvents(rootCtx, client, scoped) {
  const cut = (t, n = 1000) => (t ? String(t).slice(0, n) : '*(no text, or the bot can\'t read message text)*');
  client.on('messageDelete', (m) => {
    const ctx = m.guildId && scoped(m.guildId);
    if (!ctx || (m.author && m.author.bot)) return;
    if (m.channelId === (ctx.addons.settings('discordlogs') || {}).channelId) return;
    logEvent(ctx, client, 'messages', '🗑️ Message deleted', [`**By:** ${m.author ? `<@${m.author.id}>` : 'unknown (sent before the bot started)'}`, `**In:** <#${m.channelId}>`, cut(m.content)], C.COLORS.warn).catch(() => {});
  });
  client.on('messageUpdate', (a, b) => {
    const ctx = b.guildId && scoped(b.guildId);
    if (!ctx || (b.author && b.author.bot) || a.content === b.content || !a.content) return;
    logEvent(ctx, client, 'messages', '✏️ Message edited', [`**By:** <@${b.author.id}> in <#${b.channelId}> · [jump](${b.url})`, `**Before:** ${cut(a.content, 900)}`, `**After:** ${cut(b.content, 900)}`]).catch(() => {});
  });
  client.on('guildMemberAdd', (m) => {
    const ctx = scoped(m.guild.id);
    if (ctx) logEvent(ctx, client, 'joins', '📥 Joined', [`<@${m.id}> (${esc(m.user.tag || m.user.username)})`, `Account made <t:${Math.floor(m.user.createdTimestamp / 1000)}:R>`], C.COLORS.ok).catch(() => {});
  });
  client.on('guildMemberRemove', (m) => {
    const ctx = scoped(m.guild.id);
    if (ctx) logEvent(ctx, client, 'joins', '📤 Left', [`<@${m.id}> (${esc(m.user.tag || m.user.username)})`, m.joinedTimestamp ? `Joined <t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : '', m.roles && m.roles.cache ? `Roles: ${[...m.roles.cache.values()].filter((r) => r.id !== m.guild.id).map((r) => r.name).join(', ') || 'none'}` : '']).catch(() => {});
  });
  client.on('guildMemberUpdate', (a, b) => {
    const ctx = scoped(b.guild.id);
    if (!ctx) return;
    const lines = [];
    if (a.nickname !== b.nickname) lines.push(`**Nickname:** ${esc(a.nickname || '(none)')} → ${esc(b.nickname || '(none)')}`);
    if (a.roles && b.roles && a.roles.cache && b.roles.cache) {
      const added = [...b.roles.cache.values()].filter((r) => !a.roles.cache.has(r.id)).map((r) => r.name);
      const removed = [...a.roles.cache.values()].filter((r) => !b.roles.cache.has(r.id)).map((r) => r.name);
      if (added.length) lines.push(`**Roles added:** ${added.map(esc).join(', ')}`);
      if (removed.length) lines.push(`**Roles removed:** ${removed.map(esc).join(', ')}`);
    }
    if (lines.length) logEvent(ctx, client, 'members', '👤 Member updated', [`<@${b.id}>`, ...lines]).catch(() => {});
  });
  client.on('voiceStateUpdate', (a, b) => {
    const ctx = scoped(b.guild.id);
    if (!ctx || a.channelId === b.channelId) return;
    const who = `<@${b.id}>`;
    const line = !a.channelId ? `${who} joined <#${b.channelId}>` : !b.channelId ? `${who} left <#${a.channelId}>` : `${who} moved <#${a.channelId}> → <#${b.channelId}>`;
    logEvent(ctx, client, 'voice', '🔊 Voice', [line]).catch(() => {});
  });
  for (const [ev, title] of [['channelCreate', '➕ Channel made'], ['channelDelete', '➖ Channel deleted'], ['roleCreate', '➕ Role made'], ['roleDelete', '➖ Role deleted']]) {
    client.on(ev, (x) => {
      const ctx = x.guild && scoped(x.guild.id);
      if (ctx) logEvent(ctx, client, 'server', title, [`**${esc(x.name)}**`]).catch(() => {});
    });
  }
}

module.exports = {
  setSticky, removeSticky, bumpSticky, stickyTimers, parseFaq, answerFaq, onReaction, levelFor, xpFor, addXp, levelBoard, checkSpam, recent,
  postQotd, addReminder, sendReminders, addHours, shouldBeOpen, applyHours, logEvent, installLogEvents,
};
