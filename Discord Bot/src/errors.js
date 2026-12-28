'use strict';

/** An expected problem. Its message is shown to the Discord user as-is. */
class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

/**
 * v50.1: plain words for the Discord errors people actually run into, instead of
 * "Something went wrong". Returns null for anything else.
 */
const DISCORD_PLAIN = {
  50013: "Discord didn't let the bot do that: it's missing a permission. In Server Settings > Roles, give the bot's role that permission and move it above the member's highest role. Also check the channel's own permissions.",
  50001: "The bot can't see that channel. Give the bot's role View Channel and Send Messages in that channel.",
  10003: "That channel doesn't exist any more. Pick another one.",
  10004: "The bot isn't in that server any more.",
  10007: "That person isn't in the server any more.",
  10008: "That message was deleted.",
  10011: "That role doesn't exist any more.",
  10013: "Discord couldn't find that user.",
  10026: "That person isn't banned.",
  10062: 'That took too long and Discord gave up. Try again.',
  40060: 'Someone already answered that.',
  50007: "That person doesn't accept direct messages from this server.",
  50024: "Discord doesn't allow that in this kind of channel.",
  50034: 'Discord only lets bots bulk-delete messages from the last 14 days.',
  50035: "Discord didn't accept the message: something in it is too long or empty.",
  30005: 'The server already has the most roles Discord allows.',
  30013: 'The server already has the most channels Discord allows.',
};
function plainDiscordError(err) {
  if (!err || typeof err !== 'object') return null;
  const fromDiscord = /^DiscordAPIError/.test(String(err.name || '')) || (err.rawError && typeof err.code === 'number');
  if (!fromDiscord) return null;
  if (DISCORD_PLAIN[err.code]) return DISCORD_PLAIN[err.code];
  if (err.status === 429) return 'Discord said "slow down". Wait a moment and try again.';
  if (err.status >= 500) return 'Discord is having problems right now. Try again in a minute.';
  return null;
}

/**
 * v52.1: looks someone up in a Discord server. Returns the member, or null only when Discord says
 * they aren't there. Throws if Discord isn't answering, so "couldn't check" is never taken for "gone".
 */
async function findMember(guild, id) {
  try {
    return (await guild.members.fetch(String(id))) || null;
  } catch (err) {
    if (err && (err.code === 10007 || err.code === 10013)) return null;
    throw err;
  }
}

module.exports = { UserError, plainDiscordError, findMember };
