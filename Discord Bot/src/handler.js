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
      if (rootCtx.addons) await require('./addons').handleComponent(interaction, rootCtx);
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
        else if (!isAllowed(command, interaction, config)) await note("You don't have a role that's allowed to use this command.");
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

    if (!isAllowed(command, interaction, config)) {
      await interaction.reply({ content: "You don't have a role that's allowed to use this command.", flags: MessageFlags.Ephemeral }).catch(() => {});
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

    try {
      await command.execute(interaction, ctx);
    } catch (err) {
      const expected = err instanceof UserError || err instanceof RobloxError;
      if (!expected) console.error(`[/${interaction.commandName}]`, err);
      const message = expected ? err.message : 'Something went wrong running that command. The details are in the bot window.';
      const payload = { content: '', embeds: [errorEmbed(message)], components: [] };
      if (interaction.deferred || interaction.replied) await interaction.editReply(payload).catch(() => {});
      else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  };
}

module.exports = { createInteractionHandler, isAllowed, addonOn };
