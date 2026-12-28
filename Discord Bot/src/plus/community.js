'use strict';

/** v35 community: advent calendar, specials board, partnerships, new member check. */

const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const C = require('../staffplus/common');
const { UserError, findMember } = require('../errors');
const { ps, newId } = require('./store');

const { esc, DAY } = C;
const EVENTS_STORE = 'AdminBot_Events'; // the game reads "specials" and "lock" from here

// ---------------------------------------------------------------- advent calendar

const TREATS = ['🍪 a warm cookie', '☕ a festive latte', '🧁 a gingerbread cupcake', '🍫 a hot chocolate with marshmallows', '🥐 a cinnamon croissant', '🍩 a sprinkle doughnut', '🎄 a candy cane cookie', '🧇 a waffle', '🍰 a slice of yule log', '🥧 a mince pie', '🍮 a caramel pudding', '🍓 strawberry cake', '🥛 a glass of eggnog', '🍬 a bag of sweets', '🫖 a pot of tea', '🍯 honey toast', '🧋 a bubble tea', '🍦 a peppermint ice cream', '🥨 a pretzel', '🍒 a cherry tart', '🍵 a matcha latte', '🎂 birthday cake (it\'s someone\'s birthday!)', '⭐ a star-shaped biscuit', '🎁 the big present'];

function adventDay(s, now = Date.now()) {
  const t = C.londonParts(now);
  if (t.m !== Number(s.month || 12)) return null;
  if (t.d < Number(s.firstDay || 1) || t.d > Number(s.lastDay || 24)) return null;
  return { day: t.d, year: t.y };
}

function adventPanel(s, now = Date.now()) {
  const d = adventDay(s, now);
  const last = Number(s.lastDay || 24);
  return {
    embeds: [new C.EmbedBuilder().setColor(0xc0392b).setTitle('🎄 Cafe advent calendar')
      .setDescription(d ? `**Door ${d.day}** is open today! Press the button to open it and get **${d.day === last ? s.lastDayPoints : s.points} cafe points**.\n\nCome back every day. Opening every door gets you a bonus at the end.\nYou need to have linked your Roblox account with \`/verify\`. Points reach you next time you're in the cafe.` : 'The advent calendar is closed right now. See you in December! 🎅')],
    components: d ? [C.row(C.btn('ao|advent|open|x', `Open door ${d.day}`, C.ButtonStyle.Success, '🎁'))] : [],
  };
}

/** Someone pressed "Open door". */
async function openDoor(ctx, discordId, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('advent')) throw new UserError('The advent calendar is closed right now.');
  const s = root.addons.settings('advent');
  const d = adventDay(s, now);
  if (!d) throw new UserError('The advent calendar is closed right now. See you in December!');
  const link = C.mustLink(root, discordId);
  const store = ps(root);
  const year = (store.advent[d.year] = store.advent[d.year] || {});
  const mine = (year[String(discordId)] = year[String(discordId)] || []);
  if (mine.includes(d.day)) throw new UserError(`You've already opened door ${d.day}. Come back tomorrow! 🎄`);
  mine.push(d.day);
  store.save();
  const last = Number(s.lastDay || 24);
  const first = Number(s.firstDay || 1);
  let points = d.day === last ? Number(s.lastDayPoints) || 0 : Number(s.points) || 0;
  const all = mine.length === last - first + 1;
  if (all) points += Number(s.allDoorsBonus) || 0;
  if (points > 0 && root.cloud && root.cloud.configured) await require('../addons/attendance').giftPoints(root, link.robloxId, points, `Advent calendar door ${d.day}`, { later: true });
  const treat = TREATS[(d.day - 1) % TREATS.length];
  return { day: d.day, points, treat, opened: mine.length, all };
}

async function updateAdventPanel(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('advent')) return null;
  const s = root.addons.settings('advent');
  if (!s.channelId) return null;
  const d = adventDay(s, now);
  const key = d ? `door-${d.year}-${d.day}` : 'closed';
  const store = ps(root);
  const b = store.done.adventPanel || {};
  if (b.key === key && b.channelId === s.channelId) return b.messageId;
  const edited = b.messageId && b.channelId === s.channelId ? await C.editPosted(client, b.channelId, b.messageId, adventPanel(s, now)) : false;
  if (edited === null) return null; // v52.2: Discord isn't answering: try again next time
  if (edited) {
    store.done.adventPanel = { ...b, key };
    store.save();
    return b.messageId;
  }
  const msg = await C.post(client, s.channelId, adventPanel(s, now));
  if (!msg) return null;
  store.done.adventPanel = { channelId: s.channelId, messageId: msg.id, key };
  store.save();
  return msg.id;
}

// ---------------------------------------------------------------- specials board

function cleanSpecials(list) {
  if (!Array.isArray(list)) throw new UserError('Add at least one special.');
  const items = list.slice(0, 6).map((x) => ({ name: String((x && x.name) || '').trim().slice(0, 40), note: String((x && x.note) || '').trim().slice(0, 80), price: Math.max(0, Math.min(100000, Math.floor(Number(x && x.price) || 0))) })).filter((x) => x.name);
  return items;
}

function specialsEmbed(sp) {
  return new C.EmbedBuilder().setColor(0xd35400).setTitle(`☕ ${sp.title || "Today's specials"}`)
    .setDescription(sp.items.length ? sp.items.map((x) => `**${esc(x.name)}**${x.price ? ` · ${x.price} 🪙` : ''}${x.note ? `\n${esc(x.note)}` : ''}`).join('\n\n') : 'No specials right now.')
    .setFooter({ text: 'Come and try them in the cafe!' }).setTimestamp(sp.updated || Date.now());
}

/** Saves the specials, tells the game and updates the Discord message. */
async function setSpecials(ctx, client, { title, items, by, announce = false }) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('specials')) throw new UserError('Switch on the Specials board add-on first.');
  const store = ps(root);
  store.specials = { title: String(title || '').trim().slice(0, 40) || "Today's specials", items: cleanSpecials(items), updated: Date.now(), by: String(by || '') };
  store.save();
  const value = { title: store.specials.title, items: store.specials.items, updated: Math.floor(store.specials.updated / 1000) };
  const problems = [];
  if (root.cloud && root.cloud.configured) {
    const { universes } = require('../extras/community');
    for (const u of universes(root)) await root.cloud.setDataStoreValue(u, EVENTS_STORE, 'specials', value).catch((err) => problems.push(err.message));
    if (announce && store.specials.items.length) await root.cloud.publish({ action: 'announce', title: store.specials.title, text: `New: ${store.specials.items.map((x) => x.name).join(', ')}!` }).catch(() => {});
  }
  const s = root.addons.settings('specials');
  if (s.channelId) {
    const b = store.done.specialsMsg || {};
    const payload = { embeds: [specialsEmbed(store.specials)] };
    const edited = b.messageId && b.channelId === s.channelId ? await C.editPosted(client, b.channelId, b.messageId, payload, { keep: 720 }) : false;
    if (edited === false) {
      const msg = await C.post(client, s.channelId, payload);
      if (msg) store.done.specialsMsg = { channelId: s.channelId, messageId: msg.id };
      store.save();
    }
  }
  return { specials: store.specials, problems };
}

// ---------------------------------------------------------------- partnerships

function cleanPartner(p) {
  const name = String(p.name || '').trim().slice(0, 60);
  if (!name) throw new UserError("Give the partner's name.");
  const link = String(p.link || '').trim().slice(0, 200);
  if (link && !/^https:\/\/(discord\.gg|discord\.com\/invite|www\.roblox\.com|roblox\.com)\//i.test(link)) throw new UserError('The link must be a Discord invite (https://discord.gg/...) or a Roblox link.');
  const renew = p.renew ? Date.parse(String(p.renew)) : NaN;
  return {
    name,
    link,
    ad: String(p.ad || '').trim().slice(0, 1500),
    contact: /^\d{15,25}$/.test(String(p.contact || '').trim()) ? String(p.contact).trim() : '',
    renew: Number.isFinite(renew) ? renew : null,
    everyDays: Math.max(0, Math.min(90, Math.floor(Number(p.everyDays) || 0))),
  };
}

function savePartner(ctx, body, by) {
  const store = ps(ctx);
  const clean = cleanPartner(body);
  if (body.id) {
    const p = store.partners.find((x) => x.id === String(body.id));
    if (!p) throw new UserError('That partner was removed.');
    const renewChanged = p.renew !== clean.renew;
    Object.assign(p, clean, { updatedBy: by });
    if (renewChanged) p.reminded = false;
    store.save();
    return p;
  }
  if (store.partners.length >= 100) throw new UserError('You can have up to 100 partners.');
  const p = { id: newId(), ...clean, added: Date.now(), by, lastPosted: 0, reminded: false };
  store.partners.push(p);
  store.save();
  return p;
}

function removePartner(ctx, id) {
  const store = ps(ctx);
  const i = store.partners.findIndex((x) => x.id === String(id));
  if (i < 0) throw new UserError('That partner was already removed.');
  const [p] = store.partners.splice(i, 1);
  store.save();
  return p;
}

function partnerAd(p) {
  return {
    embeds: [new C.EmbedBuilder().setColor(0x8e44ad).setTitle(`🤝 Our partner: ${p.name}`).setDescription(`${esc(p.ad) || 'Go and say hi!'}${p.link ? `\n\n${p.link}` : ''}`.slice(0, 4000))],
  };
}

/** Posts partner ads that are due, and reminds managers about renewals. */
async function runPartners(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('partners')) return { posted: 0, reminded: 0 };
  const s = root.addons.settings('partners');
  const store = ps(root);
  let posted = 0;
  let reminded = 0;
  for (const p of store.partners) {
    if (s.channelId && p.everyDays > 0 && now - (p.lastPosted || 0) >= p.everyDays * DAY) {
      const msg = await C.post(client, s.channelId, partnerAd(p));
      if (msg) {
        p.lastPosted = now;
        posted += 1;
      }
    }
    if (p.renew && !p.reminded && p.renew - now <= Number(s.remindDays || 3) * DAY) {
      p.reminded = true;
      reminded += 1;
      const channelId = s.reminderChannelId || root.config.logChannelId;
      await C.post(client, channelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle(`🤝 Partnership renewal: ${p.name}`).setDescription(`The partnership with **${esc(p.name)}** is due for renewal <t:${Math.floor(p.renew / 1000)}:R> (<t:${Math.floor(p.renew / 1000)}:D>).${p.contact ? ` Their contact: <@${p.contact}>.` : ''}`)] }, { keep: 1440 });
    }
  }
  if (posted || reminded) store.save();
  return { posted, reminded };
}

// ---------------------------------------------------------------- new member check

const gateKey = (guildId, userId) => `${guildId}:${userId}`;

function gatePanel() {
  return {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('👋 Welcome to the cafe!').setDescription("Before you can chat, press the button and answer one quick question. It's just to keep bots out.")],
    components: [C.row(C.btn('ao|gate|start|x', "I'm not a bot", C.ButtonStyle.Success, '✅'))],
  };
}

function gateQuestion(ctx, member, rnd = Math.random) {
  const a = 2 + Math.floor(rnd() * 8);
  const b = 2 + Math.floor(rnd() * 8);
  const store = ps(ctx);
  const key = gateKey(member.guild.id, member.id);
  const g = store.gate[key] || (store.gate[key] = { joined: Date.now(), tries: 0 });
  g.answer = a + b;
  store.save();
  return new ModalBuilder().setCustomId('ao|gate|answer|x').setTitle('Quick check').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('a').setLabel(`What is ${a} + ${b}?`).setStyle(TextInputStyle.Short).setMaxLength(4).setRequired(true)));
}

async function checkGateAnswer(ctx, member, answer) {
  const s = ctx.addons.settings('gate');
  const store = ps(ctx);
  const key = gateKey(member.guild.id, member.id);
  const g = store.gate[key];
  if (!g || !g.answer) throw new UserError('Press the button again to get a question.');
  if (Number(String(answer).trim()) !== g.answer) {
    g.tries = (g.tries || 0) + 1;
    g.answer = null;
    store.save();
    if (g.tries >= 5 && s.kickHours > 0) {
      await member.kick('Failed the new member check 5 times').catch(() => {});
      throw new UserError('Too many wrong answers.');
    }
    throw new UserError("That's not right. Press the button to try another question.");
  }
  if (!s.roleId) throw new UserError('Staff have not picked the member role yet. Please tell a staff member.');
  await member.roles.add(s.roleId, 'Passed the new member check');
  delete store.gate[key];
  store.save();
  return true;
}

function onGateJoin(ctx, member) {
  if (!ctx.addons.enabled('gate') || member.user.bot) return;
  const store = ps(ctx);
  store.gate[gateKey(member.guild.id, member.id)] = { joined: Date.now(), tries: 0 };
  store.save();
}

/** Kicks people who never passed (if switched on), and keeps the panel posted. */
async function gateSweep(ctx, client, guild, now = Date.now()) {
  if (!ctx.addons.enabled('gate') || !guild) return 0;
  const s = ctx.addons.settings('gate');
  const store = ps(ctx);
  if (s.channelId) {
    const pk = `gatePanel:${guild.id}`;
    const b = store.done[pk];
    if (!b || b.channelId !== s.channelId) {
      const msg = await C.post(client, s.channelId, gatePanel());
      if (msg) {
        store.done[pk] = { channelId: s.channelId, messageId: msg.id };
        store.save();
      }
    }
  }
  let kicked = 0;
  if (Number(s.kickHours) > 0) {
    for (const [key, g] of Object.entries(store.gate)) {
      if (!key.startsWith(`${guild.id}:`) || now - g.joined < Number(s.kickHours) * 3600_000) continue;
      let member;
      try { member = await findMember(guild, key.split(':')[1]); } catch { continue; } // v52.1: Discord isn't answering: next time
      if (!member || (s.roleId && member.roles.cache.has(s.roleId))) {
        delete store.gate[key];
        continue;
      }
      if (!g.told) await member.send({ content: `You were removed from **${guild.name}** because you didn't finish the new member check. You're welcome to join again!` }).catch(() => {});
      g.told = true;
      try {
        await member.kick('Did not finish the new member check');
        kicked += 1;
      } catch (err) {
        if (require('../outbox').notAnswering(err)) continue; // v52.2: Discord isn't answering: try again in 10 minutes
      }
      delete store.gate[key];
    }
    store.save();
  }
  return kicked;
}

module.exports = { adventDay, adventPanel, openDoor, updateAdventPanel, TREATS, setSpecials, specialsEmbed, cleanSpecials, savePartner, removePartner, runPartners, partnerAd, gatePanel, gateQuestion, checkGateAnswer, onGateJoin, gateSweep, EVENTS_STORE };
