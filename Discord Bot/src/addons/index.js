'use strict';

/**
 * Starts the add-ons, and handles their buttons and forms in Discord.
 * Buttons and forms use custom IDs like "ao|loa|approve|<id>", so they still work
 * after the bot restarts.
 */

const { MessageFlags } = require('discord.js');
const { AddonStore, ADDONS } = require('./registry');
const { AddonState } = require('./state');
const { LoaStore, decide: decideLoa, checkRoles } = require('./loa');
const { ApplicationStore, submit: submitApplication, decide: decideApplication } = require('./applications');
const { TicketStore, open: openTicket, close: closeTicket, canClose } = require('./tickets');
const { syncBatch } = require('./roleSync');
const { sampleAttendance } = require('./attendance');
const { checkWeekly } = require('./highlights');
const { backupNow, copyOffsite } = require('./backups');
const { checkHealth } = require('./health');
const { onMemberAdd } = require('./welcome');
const { UserError } = require('../errors');
const { ServerStore, isOurServer, ourServerIds, scopeCtx } = require('../servers');
const { RobloxError } = require('../roblox');
const { errorEmbed, embed, COLORS, hasAccess } = require('../util');

/** Makes the add-on stores on ctx (index.js does this; tests and the dashboard may too). */
function ensureAddonStores(ctx) {
  if (!ctx.addons) ctx.addons = new AddonStore();
  if (!ctx.addonState) ctx.addonState = new AddonState();
  if (!ctx.loa) ctx.loa = new LoaStore();
  if (!ctx.applications) ctx.applications = new ApplicationStore();
  if (!ctx.tickets) ctx.tickets = new TicketStore();
  if (!ctx.servers) ctx.servers = new ServerStore();
  require('../servers').applyMainSettings(ctx); // roles and channels changed on the dashboard win over settings.txt
  return ctx;
}

/** Discord "intents" the switched-on add-ons need (Developer Portal switches), in any of our servers. */
function wantedIntents(addons, ctx = null) {
  const stores = ctx ? ourServerIds(ctx).map((id) => scopeCtx(ctx, id).addons) : [addons];
  return {
    members: stores.some((a) => a.enabled('welcome') || a.enabled('gate') || (a.enabled('altcheck') && a.settings('altcheck').discordDays > 0) || a.enabled('invites') || a.enabled('raidguard') || a.enabled('boosters') || (a.enabled('discordlogs') && (a.settings('discordlogs').joins || a.settings('discordlogs').members))),
    content: stores.some((a) => a.enabled('tickets') || a.enabled('modmail') || a.enabled('scamguard') || a.enabled('faq') || a.enabled('spamguard') || a.enabled('gamepanellog') || (a.enabled('discordlogs') && a.settings('discordlogs').messages)),
    invites: stores.some((a) => a.enabled('invites')),
    messages: stores.some((a) => a.enabled('sticky') || a.enabled('levels') || a.enabled('starboard') || a.enabled('inactivecheck')), // no Developer Portal switch needed
    dms: stores.some((a) => a.enabled('modmail')), // modmail: DMs to the bot (no Developer Portal switch needed)
    reactions: stores.some((a) => a.enabled('starboard')),
    voice: stores.some((a) => a.enabled('discordlogs') && a.settings('discordlogs').voice),
  };
}

const isManager = (interaction, config) => hasAccess(interaction, [...config.groupModRoleIds, ...config.rankingRoleIds]);

/** Every add-on button and form comes through here. */
async function handleComponent(interaction, rootCtx) {
  const [, addon, action, id] = String(interaction.customId).split('|');
  const staffPlus = require('../staffplus');
  if (staffPlus.ADDONS.has(addon)) return staffPlus.handleComponent(interaction, rootCtx); // also works in DMs
  const extras = require('../extras');
  if (extras.ADDONS.has(addon)) return extras.handleComponent(interaction, rootCtx);
  const more = require('../more');
  if (more.ADDONS.has(addon)) return more.handleComponent(interaction, rootCtx); // also works in DMs (/mydata)
  const plus = require('../plus');
  if (plus.ADDONS.has(addon)) return plus.handleComponent(interaction, rootCtx);
  if (!isOurServer(rootCtx, interaction.guildId)) return undefined;
  const ctx = scopeCtx(rootCtx, interaction.guildId); // that server's roles and add-on settings
  const config = ctx.config;
  const reply = async (payload) => {
    const p = typeof payload === 'string' ? { embeds: [embed(COLORS.ok, 'Done', payload)] } : payload;
    if (interaction.deferred || interaction.replied) return interaction.editReply(p).catch(() => {});
    return interaction.reply({ ...p, flags: MessageFlags.Ephemeral }).catch(() => {});
  };
  try {
    if (addon === 'loa') {
      if (!ctx.addons.enabled('loa')) throw new UserError('The leave of absence add-on is turned off.');
      if (!isManager(interaction, config)) throw new UserError('Only staff managers (your mod or ranking roles) can approve or deny leave.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const item = await decideLoa(ctx, interaction.client, id, action === 'approve', interaction.user.tag);
      return reply(`Leave for **${item.name}** ${item.status}. ${item.dmNote}`);
    }
    if (addon === 'apply') {
      if (!ctx.addons.enabled('applications')) throw new UserError('Applications are turned off.');
      if (action === 'submit') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await submitApplication(ctx, interaction);
        return reply({ embeds: [embed(COLORS.ok, 'Application sent', "Thanks! Your application has been sent to the managers. You'll get a DM when there's a decision.")] });
      }
      if (!isManager(interaction, config)) throw new UserError('Only staff managers (your mod or ranking roles) can decide applications.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const item = await decideApplication(ctx, interaction.client, id, action === 'accept', interaction.user.tag);
      return reply(`Application from **${item.robloxName || item.discordTag}** ${item.status}. ${item.dmNote}`);
    }
    if (addon === 'ticket') {
      if (action === 'open') {
        if (!ctx.addons.enabled('tickets')) throw new UserError('Tickets are turned off.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { channel } = await openTicket(ctx, interaction, id);
        return reply({ embeds: [embed(COLORS.ok, 'Ticket opened', `Your ticket is open: <#${channel.id}>. Staff will reply there.`)] });
      }
      if (action === 'close') {
        const item = ctx.tickets.get(id);
        if (!item) throw new UserError('That ticket no longer exists.');
        if (!canClose(ctx, interaction, item)) throw new UserError('Only the person who opened the ticket, or staff, can close it.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await closeTicket(ctx, interaction.client, item, interaction.user.tag);
        return reply('Ticket closed. A copy of the chat has been saved, and this channel will be deleted in 5 seconds.');
      }
    }
  } catch (err) {
    const expected = err instanceof UserError || err instanceof RobloxError;
    const plain = expected ? null : require('../errors').plainDiscordError(err);
    if (plain) console.warn(`[add-on ${addon}] ${err.message}`);
    else if (!expected) console.error(`[add-on ${addon}]`, err);
    return reply({ embeds: [errorEmbed(expected ? err.message : plain || 'Something went wrong. The details are in the bot window.')] });
  }
  return undefined;
}

/** Starts every add-on timer. Returns a function that stops them (for tests). */
function startAddons(ctx, client) {
  ensureAddonStores(ctx);
  const timers = [];
  const every = (ms, name, fn, first = true) => {
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      try {
        await fn();
      } catch (err) {
        console.error(`[${name}]`, err.message);
      } finally {
        busy = false;
      }
    };
    if (first) setTimeout(run, 5000);
    timers.push(setInterval(run, ms));
  };

  const eachServer = async (fn) => {
    for (const id of ourServerIds(ctx)) await fn(scopeCtx(ctx, id), id);
  };
  every(10 * 60_000, 'role sync', () => eachServer(async (sctx, id) => {
    if (!sctx.addons.enabled('rolesync')) return;
    const r = await syncBatch(sctx, client);
    const where = id === String(ctx.config.serverId) ? '' : ` (${(client.guilds.cache.get(id) || {}).name || id})`;
    if (r.changed) console.log(`Role sync${where}: updated ${r.changed} of ${r.checked} members.`);
    if (r.problems.length) console.warn(`Role sync${where}: ${r.problems.join('; ')}`);
  }));
  every(2 * 60_000, 'attendance', () => sampleAttendance(ctx), false);
  every(10 * 60_000, 'leave', () => checkRoles(ctx, client));
  every(60_000, 'waiting messages', () => require('../outbox').flush(client, ctx), false); // v52.2
  every(60_000, 'weekly highlights', () => eachServer((sctx) => checkWeekly(sctx, client)), false);
  every(60 * 60_000, 'backups', async () => {
    if (!ctx.addons.enabled('backups')) return;
    const bs = ctx.addons.settings('backups');
    const made = backupNow({ keep: bs.keep });
    if (made) {
      console.log(`Backup: saved the data folder to ${made}`);
      for (const r of copyOffsite(made, bs)) {
        if (r.ok) console.log(`Backup: copied to ${r.where}.`);
        else console.warn(`Backup: couldn't copy to ${r.where}: ${r.error}.`);
        ctx.addonState.set('backupCopy', { ok: r.ok, where: r.where, error: r.error || '', at: Date.now() }); // Mac Mini health add-on
      }
    }
    // v49: once a month, check the newest backup could really be restored
    const month = new Date().toISOString().slice(0, 7);
    if (bs.monthlyCheck && new Date().getDate() >= 1 && (ctx.addonState.get('backupCheck', {}) || {}).month !== month) {
      const B = require('./backups');
      const newest = B.listBackups().find((n) => /^\d{4}-\d{2}-\d{2}$/.test(n));
      if (!newest) return;
      let r;
      try { r = B.checkBackup(newest); } catch (err) { r = { ok: false, name: newest, files: 0, bytes: 0, bad: [String(err.message)], missing: [] }; }
      ctx.addonState.set('backupCheck', { month, ok: r.ok, name: newest, at: Date.now() });
      const { EmbedBuilder } = require('discord.js');
      const { COLORS } = require('../util');
      const e = new EmbedBuilder().setColor(r.ok ? COLORS.ok : COLORS.danger).setTitle(r.ok ? '✅ Monthly backup check' : '⚠️ Monthly backup check: problem').setDescription(B.describeCheck(r)).setTimestamp(Date.now());
      if (ctx.config.logChannelId && client) {
        const ch = await client.channels.fetch(ctx.config.logChannelId).catch(() => null);
        if (ch && typeof ch.send === 'function') await ch.send({ embeds: [e] }).catch(() => {});
      }
      const owner = typeof ctx.ownerDiscordId === 'function' ? ctx.ownerDiscordId() : null;
      const user = owner && client && client.users ? await client.users.fetch(owner).catch(() => null) : null;
      if (user) await user.send({ embeds: [e] }).catch(() => {});
      console.log(`Backup check: ${B.describeCheck(r)}`);
    }
  });
  every(15 * 60_000, 'health', () => checkHealth(ctx, client));
  every(3 * 60 * 60_000, 'game check', () => require('./gamewatch').checkGames(ctx, client));
  every(5 * 60_000, 'join screening', () => require('./joinScreen').screenJoins(ctx, client));
  require('./banSync').installBanSync(ctx, client);
  require('../staffplus').startStaffPlus(ctx, client, every); // v25 staff features (each one checks its own add-on)
  require('../extras').startExtras(ctx, client, every); // v31 add-ons
  require('../more').startMore(ctx, client, every); // v32 features
  require('../plus').startPlus(ctx, client, every); // v35 features
  require('../big').startBig(ctx, client, every); // v42 features

  if (client && typeof client.on === 'function') {
    client.on('guildMemberAdd', (member) => {
      if (!isOurServer(ctx, member.guild.id)) return;
      const sctx = scopeCtx(ctx, member.guild.id);
      onMemberAdd(sctx, member).catch((err) => console.error('[welcome]', err.message));
      require('./altCheck').onJoinCheck(sctx, member).catch((err) => console.error('[new account warnings]', err.message));
      if (sctx.addons.enabled('rolesync') && ctx.links.get(member.id)) {
        const { syncMember } = require('./roleSync');
        syncMember(sctx, member.guild, member.id).catch(() => {});
      }
    });
  }
  return () => timers.forEach(clearInterval);
}

module.exports = { ensureAddonStores, wantedIntents, handleComponent, startAddons, ADDONS };
