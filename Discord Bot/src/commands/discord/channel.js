'use strict';

/**
 * /channel lock | unlock | slowmode | purge
 * v49: the four channel tools in one command (frees space for new commands; Discord allows 100).
 * Each one still runs the same code as before (the _lock.js, _unlock.js, _slowmode.js and _purge.js files).
 */

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { UserError } = require('../../errors');

const PARTS = {
  lock: require('./_lock'),
  unlock: require('./_unlock'),
  slowmode: require('./_slowmode'),
  purge: require('./_purge'),
};
// What each part needs in Discord (Discord only checks Manage Channels for /channel as a whole)
const NEEDS = { lock: 'ManageChannels', unlock: 'ManageChannels', slowmode: 'ManageChannels', purge: 'ManageMessages' };
const NEED_LABEL = { ManageChannels: 'Manage Channels', ManageMessages: 'Manage Messages' };

/** Copies an option from the old command into the new subcommand. */
function copyOption(sub, o) {
  const setCommon = (x) => {
    x.setName(o.name).setDescription(o.description).setRequired(Boolean(o.required));
    if (o.min_value !== undefined && x.setMinValue) x.setMinValue(o.min_value);
    if (o.max_value !== undefined && x.setMaxValue) x.setMaxValue(o.max_value);
    if (o.min_length !== undefined && x.setMinLength) x.setMinLength(o.min_length);
    if (o.max_length !== undefined && x.setMaxLength) x.setMaxLength(o.max_length);
    if (o.channel_types && x.addChannelTypes) x.addChannelTypes(...o.channel_types);
    if (o.choices && x.addChoices) x.addChoices(...o.choices);
    if (o.autocomplete && x.setAutocomplete) x.setAutocomplete(true);
    return x;
  };
  const add = {
    3: 'addStringOption', 4: 'addIntegerOption', 5: 'addBooleanOption', 6: 'addUserOption',
    7: 'addChannelOption', 8: 'addRoleOption', 9: 'addMentionableOption', 10: 'addNumberOption', 11: 'addAttachmentOption',
  }[o.type];
  if (!add) throw new Error(`/channel: can't copy option type ${o.type}`);
  sub[add](setCommon);
}

const data = new SlashCommandBuilder()
  .setName('channel')
  .setDescription('Channel tools: lock, unlock, slowmode and purge')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);
for (const [name, mod] of Object.entries(PARTS)) {
  const json = mod.data.toJSON();
  data.addSubcommand((s) => {
    s.setName(name).setDescription(json.description);
    for (const o of json.options || []) copyOption(s, o);
    return s;
  });
}

module.exports = {
  access: 'discord',
  parts: Object.keys(PARTS),
  data,
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const part = PARTS[sub];
    if (!part) throw new UserError('Pick lock, unlock, slowmode or purge.');
    const need = NEEDS[sub];
    const perms = interaction.memberPermissions;
    if (need && perms && typeof perms.has === 'function' && !perms.has(PermissionFlagsBits[need]) && !interaction.__ticksAllowed) {
      return interaction.reply({ content: `You need the ${NEED_LABEL[need]} permission in Discord for /channel ${sub}.`, flags: MessageFlags.Ephemeral });
    }
    return part.execute(interaction, ctx);
  },
};
