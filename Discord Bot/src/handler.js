'use strict';

const { MessageFlags } = require('discord.js');
const { RobloxError } = require('./roblox');
const { UserError } = require('./errors');
const { errorEmbed, hasAccess } = require('./util');

/** Who may run a command, based on its "access" label and the roles in settings.txt. */
function isAllowed(command, interaction, config) {
  if (command.access === 'discord') return true; // Discord's own command permissions decide
  if (command.access === 'everyone') return true; // any member, e.g. /verify
  if (command.access === 'ranking') return hasAccess(interaction, [...config.rankingRoleIds, ...config.groupModRoleIds]);
  if (command.access === 'groupmod') return hasAccess(interaction, config.groupModRoleIds);
  if (command.access === 'host') return hasAccess(interaction, config.hostRoleIds && config.hostRoleIds.length ? config.hostRoleIds : [...config.rankingRoleIds, ...config.groupModRoleIds]);
  if (command.access === 'admin') return hasAccess(interaction, []); // Discord server Administrators only
  return false;
}

/**
 * v48: roles, or (when the owner switched it on) the person's own staff-account tick-boxes.
 * Returns { ok, why }.
 */
function allowedFor(command, interaction, config, rootCtx) {
  let ticks = null;
  try {
    const name = command.data && command.data.name ? command.data.name : interaction.commandName;
    ticks = require('./features/accessRules').discordAccess(rootCtx, name, interaction.user && interaction.user.id);
  } catch {
    ticks = null;
  }
  if (ticks) {
    if (ticks.allowed) {
      interaction.__ticksAllowed = true; // e.g. /channel purge doesn't also ask for the Discord permission
      return { ok: true };
    }
    const { PERMISSIONS } = require('./dashboardUsers');
    const p = PERMISSIONS.find((x) => x.key === ticks.perm);
    const label = p ? p.label.replace(/\s*\(.*$/, '') : ticks.perm;
    return { ok: false, why: ticks.why ? `Your staff account (${ticks.account}) is ${ticks.why}, so it can't use this command.` : `Your staff account (${ticks.account}) doesn't have the "${label}" permission. Ask the owner if you need it.` };
  }
  // v49: when Discord commands are shown to everyone, the bot checks the Discord permission itself
  if (command.access === 'discord') {
    try {
      const AR = require('./features/accessRules');
      const need = AR.discordPermsOf(command);
      // only the commands that are actually shown to everyone (the rest Discord still hides as before)
      if (need !== null && AR.COMMAND_PERMS[command.data.name] && AR.rules(rootCtx).get().showDiscordCommands) {
        const perms = interaction.memberPermissions;
        const ok = perms && typeof perms.has === 'function' && perms.has(need);
        if (!ok) return { ok: false, why: "You don't have the Discord permission this command needs." };
      }
    } catch {
      // fall through to the normal check
    }
  }
  return isAllowed(command, interaction, config) ? { ok: true } : { ok: false, why: "You don't have a role that's allowed to use this command." };
}

/** A command's add-on is on (a list of add-ons: any of them). Shared add-ons use the main server's switch. */
function addonOn(ctx, addon) {
  const { on } = require('./staffplus/common');
  return [].concat(addon).some((a) => on(ctx, a));
}

/** Builds the function that receives every slash command, button and autocomplete event. */
function createInteractionHandler({ config: mainConfig, commands, ctx: rootCtx }) {
  const { isOurServer, scopeCtx } = require('./servers');
  return async function onInteraction(interaction) {
    // Each of our Discord servers has its own roles and add-on settings.
    const ours = rootCtx.servers ? isOurServer(rootCtx, interaction.guildId) : interaction.guildId === mainConfig.serverId;
    const ctx = ours && rootCtx.servers ? scopeCtx(rootCtx, interaction.guildId) : rootCtx;
    const config = ours ? ctx.config : mainConfig;
    // Add-on buttons and forms (they start with "ao|") work even after a restart.
    if ((interaction.isButton?.() || interaction.isModalSubmit?.()) && String(interaction.customId).startsWith('ao|')) {
      if (rootCtx.addons) {
        // v48: staff decisions made with add-on buttons (approve leave, close a ticket, accept an application...) go in the logs too
        const watch = autoLogWatch(interaction);
        await logRun.run(watch.state, () => require('./addons').handleComponent(interaction, rootCtx));
        await buttonLog(interaction, ours ? ctx : rootCtx, watch).catch(() => {});
      }
      return;
    }
    // Other buttons are handled by the command that created them.
    // Slash commands, and "Apps" menu commands on a message (e.g. Translate to English)
    const isCommand = interaction.isChatInputCommand() || Boolean(interaction.isMessageContextMenuCommand && interaction.isMessageContextMenuCommand());
    if (!interaction.isAutocomplete() && !isCommand) return;

    if (!ours) {
      if (isCommand) {
        await interaction.reply({ content: 'This bot only works in its home server.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return;
    }

    const command = commands.get(interaction.commandName);
    if (!command || !interaction.inCachedGuild()) return;

    if (interaction.isAutocomplete()) {
      // Say why the list is empty, instead of Discord's "No options match your search".
      const note = (text) => interaction.respond([{ name: `ℹ️ ${text}`.slice(0, 100), value: 'none' }]).catch(() => {});
      try {
        if (!command.autocomplete) await interaction.respond([]);
        else if (command.addon && ctx.addons && !addonOn(ctx, command.addon)) await note('This feature is turned off right now.');
        else if (!allowedFor(command, interaction, config, rootCtx).ok) await note("You aren't allowed to use this command.");
        else await command.autocomplete(interaction, ctx);
      } catch (err) {
        console.warn(`[autocomplete /${interaction.commandName}]`, err.message);
        await note("Couldn't load the list. Try again in a moment.");
      }
      return;
    }

    if (command.addon && ctx.addons && !addonOn(ctx, command.addon)) {
      if (isCommand) await interaction.reply({ content: 'This feature is turned off right now.', flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }

    const access = allowedFor(command, interaction, config, rootCtx);
    if (!access.ok) {
      await interaction.reply({ content: access.why, flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }

    // Panic button: moderation and ranking commands are paused for everyone except the owner
    if (['ranking', 'groupmod', 'admin', 'discord'].includes(command.access) && !(command.data && command.data.name === 'panic')) {
      const { isPanic } = require('./more/guard');
      const owner = ctx && typeof ((ctx.rootCtx || ctx).ownerDiscordId) === 'function' ? (ctx.rootCtx || ctx).ownerDiscordId() : null;
      if (isPanic(ctx) && interaction.user && interaction.user.id !== owner) {
        await interaction.reply({ content: '🚨 The panic button is on, so moderation and ranking commands are paused. The owner can turn it off.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
    }

    // v50: Two-person approval for Discord commands (when switched on)
    try {
      if (await require('./plus/discordApproval').maybeWait(command, interaction, ctx)) return;
    } catch (err) {
      console.warn(`[approval] ${err.message}`);
    }

    try {
      // v46: commands that change something are always logged. Most log themselves; any that
      // didn't post a log entry while running get a short one here (from their reply).
      const watch = autoLogWatch(interaction);
      await logRun.run(watch.state, () => command.execute(interaction, ctx));
      await autoLog(interaction, ctx, command, watch).catch(() => {});
    } catch (err) {
      const expected = err instanceof UserError || err instanceof RobloxError;
      const plain = expected ? null : require('./errors').plainDiscordError(err);
      if (plain) console.warn(`[/${interaction.commandName}] ${err.message}`);
      else if (!expected) console.error(`[/${interaction.commandName}]`, err);
      const message = expected ? err.message : plain || 'Something went wrong running that command. The details are in the bot window.';
      const payload = { content: '', embeds: [errorEmbed(message)], components: [] };
      if (interaction.deferred || interaction.replied) await interaction.editReply(payload).catch(() => {});
      else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  };
}

// ---------------------------------------------------------------- v46 automatic log entries

const { AsyncLocalStorage } = require('node:async_hooks');
/** While a command runs: did it post a log entry itself? (util.postLog marks it.) */
const logRun = new AsyncLocalStorage();

/** Commands that only show information, or are a member's own (they never change anything for others). */
const NO_AUTO_LOG = new Set([
  'userinfo', 'warnings', 'invites', 'translate', 'Translate to English', 'gamestatus', 'level', 'mydata', 'case',
  'botstatus', 'groupbans', 'groupinfo', 'joinrequests', 'modstats', 'rankmembers', 'ranks', 'sessions', 'rule',
  'servers', 'staff', 'remindme', 'birthday', 'review', 'apply', 'ticket', 'appeal', 'bug', 'suggest', 'kudos',
  'reply', 'shift', 'update', 'verify', 'history', 'strikes', 'notes', 'whois', 'profile', 'help', 'stats',
  'gamebans', 'ingame', 'moderators', 'quizblacklisted', 'quizpending', 'grouplog', 'activity',
]);
/** Subcommands that only look things up. */
const LOOK_ONLY = /^(status|list|show|view|info|check|lookup|search|preview|top|mine|leaderboard)$/;

/** Remembers the last thing the command replied, to describe what it did. */
function autoLogWatch(interaction) {
  const state = { logged: false, last: null };
  for (const fn of ['reply', 'editReply', 'followUp', 'update']) {
    const orig = interaction[fn];
    if (typeof orig !== 'function') continue;
    interaction[fn] = function wrapped(payload) {
      if (payload && typeof payload === 'object') state.last = payload;
      return orig.apply(this, arguments);
    };
  }
  return { state };
}

async function autoLog(interaction, ctx, command, { state }) {
  if (state.logged || !interaction.isChatInputCommand || !interaction.isChatInputCommand()) return;
  const name = interaction.commandName;
  if (NO_AUTO_LOG.has(name) || command.noAutoLog) return;
  let sub = null;
  let group = null;
  try { group = interaction.options.getSubcommandGroup(false); } catch { group = null; }
  try { sub = interaction.options.getSubcommand(false); } catch { sub = null; }
  if (sub && LOOK_ONLY.test(sub)) return;
  // Only when it worked: a green/orange reply that isn't an error, a "cancelled" or a "nothing to do".
  const p = state.last || {};
  const e0 = p.embeds && p.embeds[0] ? (p.embeds[0].data || p.embeds[0]) : null;
  const title = e0 ? String(e0.title || '') : '';
  const text = e0 ? String(e0.description || '') : String(p.content || '');
  if (!e0 && !p.content) return;
  const { COLORS } = require('./util');
  if (e0 && e0.color === COLORS.danger) return;
  if (/cancel|didn.?t work|couldn.?t|can.?t|not allowed|no one|nothing|isn.?t|aren.?t|failed|turned off|error/i.test(`${title} ${String(p.content || '')}`)) return;
  if (p.flags && !title && /only you|cancel/i.test(text)) return;
  // Who or what it was used on: the first user, member or name option
  const opts = (interaction.options.data || []).flatMap((o) => (o.options ? o.options.flatMap((x) => (x.options ? x.options : [x])) : [o]));
  const targetOpt = opts.find((o) => o.user || o.member) || opts.find((o) => typeof o.value === 'string' && /user|player|name|member|who|target|roblox/i.test(o.name));
  const target = targetOpt ? (targetOpt.user ? `<@${targetOpt.user.id}> (${targetOpt.user.tag || targetOpt.user.username})` : String(targetOpt.value).slice(0, 100)) : '-';
  const other = opts.filter((o) => o !== targetOpt && o.value !== undefined && !o.user).map((o) => `${o.name}: ${String(o.channel ? `#${o.channel.name}` : o.role ? `@${o.role.name}` : o.value).slice(0, 80)}`).join(', ');
  const usage = `/${[name, group, sub].filter(Boolean).join(' ')}`;
  const { sendLog } = require('./util');
  const action = `${(title || usage).replace(/^[^\p{L}\p{N}]+/u, '').trim() || usage} (${usage})`;
  await sendLog(ctx, interaction, { action: action.slice(0, 250), target, details: [text, other].filter(Boolean).join('\n').slice(0, 1000) || undefined, color: e0 && e0.color ? e0.color : COLORS.info });
}

/** Button actions that are staff decisions (a member entering a giveaway or voting isn't logged). */
const BUTTON_ACTIONS = /^(approve|approved|deny|denied|accept|accepted|decline|reject|close|closed|reopen|claim|unclaim|fixed|wontfix|done|resolve|resolved|remove|delete|ban|unban|kick|end|reroll|ok|take|lock|unlock|archive|confirm|met|decide|clear|pass|fail|promote|demote|warn|mute|dismiss|keep|reset)$/i;

async function buttonLog(interaction, ctx, { state }) {
  if (state.logged || !interaction.guildId) return;
  const [, addon, action] = String(interaction.customId).split('|');
  if (!addon || !action || !BUTTON_ACTIONS.test(action)) return;
  const p = state.last || {};
  const e0 = p.embeds && p.embeds[0] ? (p.embeds[0].data || p.embeds[0]) : null;
  const title = e0 ? String(e0.title || '') : '';
  const text = e0 ? String(e0.description || '') : String(p.content || '');
  if (!e0 && !p.content) return;
  const { COLORS, sendLog } = require('./util');
  if (e0 && e0.color === COLORS.danger) return;
  if (/cancel|didn.?t work|couldn.?t|can.?t|not allowed|only staff|only the|isn.?t|aren.?t|failed|turned off|error|already/i.test(`${title} ${String(p.content || '')}`)) return;
  const label = (interaction.component && interaction.component.label) || action;
  await sendLog(ctx, interaction, { action: `${addon[0].toUpperCase()}${addon.slice(1)}: ${label} (button)`.slice(0, 250), target: '-', details: text.slice(0, 1000) || undefined, color: e0 && e0.color ? e0.color : COLORS.info });
}

/** util.postLog calls this: the command that's running posted its own log entry. */
function markLogged() {
  const st = logRun.getStore();
  if (st) st.logged = true;
}

module.exports = { createInteractionHandler, isAllowed, allowedFor, addonOn, markLogged, NO_AUTO_LOG, BUTTON_ACTIONS };
