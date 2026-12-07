'use strict';

/** Add-on: welcome messages and a role for new members. */

function fill(template, member) {
  return String(template)
    .replace(/\{user\}/g, `<@${member.id}>`)
    .replace(/\{name\}/g, member.displayName || member.user.username)
    .replace(/\{server\}/g, member.guild.name)
    .replace(/\{count\}/g, String(member.guild.memberCount || ''));
}

/** Runs when someone joins the server. Returns what was done (for logs and tests). */
async function onMemberAdd(ctx, member) {
  if (!ctx.addons.enabled('welcome') || member.guild.id !== ctx.config.serverId || member.user.bot) return null;
  const s = ctx.addons.settings('welcome');
  const done = { channel: false, dm: false, role: false };
  const text = fill(s.message, member).slice(0, 2000);
  if (s.channelId) {
    const channel = await member.client.channels.fetch(s.channelId).catch(() => null);
    if (channel && typeof channel.send === 'function') done.channel = await channel.send({ content: text, allowedMentions: { users: [member.id] } }).then(() => true, () => false);
  }
  if (s.dm) done.dm = await member.send(text.replace(`<@${member.id}>`, member.displayName || member.user.username)).then(() => true, () => false);
  if (s.autoRoleId) done.role = await member.roles.add(s.autoRoleId, 'Welcome role').then(() => true, () => false);
  return done;
}

module.exports = { onMemberAdd, fill };
