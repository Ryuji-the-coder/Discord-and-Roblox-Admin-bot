'use strict';

/**
 * Add-on: Roblox rank → Discord role sync.
 * Verified members (/verify) get the Discord role for their Roblox group rank,
 * and lose the roles for other ranks.
 */

const { PermissionFlagsBits } = require('discord.js');
const { UserError } = require('../errors');

/** Discord roles this add-on looks after, and the one for each Roblox rank. */
async function roleTargets(ctx, guild) {
  const s = ctx.addons.settings('rolesync');
  const groupRoles = await ctx.roblox.getRoles();
  const byRank = new Map(); // rank -> discord role id
  for (const r of groupRoles) {
    if (s.ranks[String(r.rank)]) byRank.set(r.rank, s.ranks[String(r.rank)]);
    else if (s.matchByName) {
      const match = guild.roles.cache.find((d) => d.name.trim().toLowerCase() === String(r.name).trim().toLowerCase() && d.id !== guild.id);
      if (match) byRank.set(r.rank, match.id);
    }
  }
  // Moderator and senior roles: for a range of rank numbers.
  const tiers = [
    { name: 'moderator', min: Number(s.modMinRank) || 0, max: Number(s.modMaxRank) || 255, main: s.modRoleId || null },
    { name: 'senior', min: Number(s.seniorMinRank) || 0, max: Number(s.seniorMaxRank) || 255, main: s.seniorRoleId || null },
  ].filter((t) => t.min > 0 && t.main);
  const managed = new Set(byRank.values());
  for (const t of tiers) managed.add(t.main);
  return { byRank, managed, tiers, verifiedRoleId: s.verifiedRoleId || null, nickname: s.nickname };
}

const inTier = (t, rank) => rank >= t.min && rank <= t.max;

/** Can the bot give or take this role in this server? */
function checkRole(guild, roleId, where = '') {
  const role = guild.roles.cache.get(roleId);
  const me = guild.members.me;
  if (!role) return { ok: false, why: `a role in the settings no longer exists${where} (${roleId})` };
  if (role.managed) return { ok: false, why: `${role.name}${where} belongs to an app and can't be given` };
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) return { ok: false, why: `the bot needs the Manage Roles permission${where}` };
  if (role.position >= me.roles.highest.position) return { ok: false, why: `the bot's role must be above ${role.name}${where} (Server Settings > Roles)` };
  return { ok: true, role };
}

/** Adds the roles in `want` and removes the other `managed` ones. Pushes into out. */
async function applyRoles(guild, member, want, managed, out, reasonText, where = '') {
  for (const id of want) {
    if (member.roles.cache.has(id)) continue;
    const c = checkRole(guild, id, where);
    if (!c.ok) {
      out.problems.push(c.why);
      continue;
    }
    await member.roles.add(id, reasonText).then(() => out.added.push(`${c.role.name}${where}`), (err) => out.problems.push(`couldn't give ${c.role.name}${where}: ${err.message}`));
  }
  for (const id of managed) {
    if (want.has(id) || !member.roles.cache.has(id)) continue;
    const c = checkRole(guild, id, where);
    if (!c.ok) {
      out.problems.push(c.why);
      continue;
    }
    await member.roles.remove(id, reasonText).then(() => out.removed.push(`${c.role.name}${where}`), (err) => out.problems.push(`couldn't take ${c.role.name}${where}: ${err.message}`));
  }
}

function wantedNickname(mode, user) {
  if (mode === 'username') return user.name;
  if (mode === 'display') {
    const full = user.displayName && user.displayName !== user.name ? `${user.displayName} (@${user.name})` : user.name;
    return full.length <= 32 ? full : user.name;
  }
  return null;
}

/**
 * Brings one Discord member's roles (and nickname) in line with their Roblox rank.
 * Returns { linked, rank, rankName, added: [names], removed: [names], nickname, problems: [] }.
 */
async function syncMember(ctx, guild, discordId, targets = null) {
  const out = { linked: false, rank: null, rankName: null, added: [], removed: [], nickname: null, problems: [] };
  const link = ctx.links.get(discordId);
  if (!link) return out;
  out.linked = true;
  const t = targets || (await roleTargets(ctx, guild));
  const member = await guild.members.fetch(String(discordId)).catch(() => null);
  if (!member) {
    out.problems.push('not in the Discord server');
    return out;
  }
  const membership = await ctx.roblox.getMembership(link.robloxId);
  out.rank = membership ? membership.rank : 0;
  out.rankName = membership ? membership.name : 'Not in the group';
  const reasonText = `Roblox rank: ${out.rankName}`;

  {
    const want = new Set();
    const forRank = membership ? t.byRank.get(membership.rank) : null;
    if (forRank) want.add(forRank);
    if (t.verifiedRoleId) want.add(t.verifiedRoleId);
    for (const tier of t.tiers) if (tier.main && inTier(tier, out.rank)) want.add(tier.main);
    await applyRoles(guild, member, want, t.managed, out, reasonText);

    const me = guild.members.me;
    if (t.nickname && t.nickname !== 'off') {
      const user = t.nickname === 'display' ? await ctx.roblox.getUserById(link.robloxId).catch(() => null) : { name: link.name };
      const nick = user ? wantedNickname(t.nickname, { name: user.name || link.name, displayName: user.displayName }) : null;
      if (nick && member.nickname !== nick && member.id !== guild.ownerId) {
        if (!me || !me.permissions.has(PermissionFlagsBits.ManageNicknames)) out.problems.push('the bot needs the Manage Nicknames permission');
        else if (member.roles.highest.position >= me.roles.highest.position) out.problems.push("the bot's role must be above theirs to change their nickname");
        else await member.setNickname(nick, 'Roblox username').then(() => { out.nickname = nick; }, (err) => out.problems.push(`couldn't change the nickname: ${err.message}`));
      }
    }
  }

  out.problems = [...new Set(out.problems)];
  return out;
}

const cursors = new Map(); // server -> where the last batch stopped
/**
 * Syncs verified members a batch at a time (so Roblox isn't asked too much at once).
 * Returns { checked, changed, problems: [] }.
 */
async function syncBatch(ctx, client, { limit = 40, all = false } = {}) {
  const guild = client && client.guilds ? client.guilds.cache.get(ctx.config.serverId) : null; // ctx is scoped to one server
  if (!guild) return { checked: 0, changed: 0, problems: ['the bot is not in your Discord server'] };
  const ids = Object.keys(ctx.links.data || {});
  if (!ids.length) return { checked: 0, changed: 0, problems: [] };
  const targets = await roleTargets(ctx, guild);
  const count = all ? ids.length : Math.min(limit, ids.length);
  let changed = 0;
  const problems = new Set();
  for (let i = 0; i < count; i++) {
    const id = ids[((cursors.get(guild.id) || 0) + i) % ids.length];
    const r = await syncMember(ctx, guild, id, targets).catch((err) => ({ added: [], removed: [], problems: [err.message] }));
    if (r.added.length || r.removed.length || r.nickname) changed += 1;
    for (const p of r.problems) if (p !== 'not in the Discord server') problems.add(p);
  }
  cursors.set(guild.id, ((cursors.get(guild.id) || 0) + count) % ids.length);
  return { checked: count, changed, problems: [...problems] };
}

/** Syncs one person in every server where role sync is on (after /verify, for example). */
async function syncEverywhere(ctx, client, discordId) {
  const { ourServerIds, scopeCtx } = require('../servers');
  const results = [];
  for (const id of ourServerIds(ctx)) {
    const sctx = scopeCtx(ctx, id);
    if (!sctx.addons.enabled('rolesync')) continue;
    const guild = client && client.guilds ? client.guilds.cache.get(id) : null;
    if (!guild) continue;
    const r = await syncMember(sctx, guild, discordId).catch(() => null);
    if (r) results.push({ guild: guild.name, ...r });
  }
  return results;
}

/**
 * Makes a Discord role for each Roblox group rank that doesn't have one yet,
 * named like the rank and in the same order (highest rank at the top).
 * New roles have no permissions. Existing roles are never changed.
 * Returns { created: [names], skipped: [names], left: [names] }.
 */
async function createMissingRoles(ctx, client, by = 'Staff team') {
  const guild = client && client.guilds ? client.guilds.cache.get(ctx.config.serverId) : null;
  if (!guild) throw new UserError("The bot can't see your Discord server right now.");
  const me = guild.members.me;
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) throw new UserError('The bot needs the Manage Roles permission in your Discord server first (Server Settings > Roles > the bot\'s role).');
  const s = ctx.addons.settings('rolesync');
  const skip = s.createSkip || 'both';
  const groupRoles = (await ctx.roblox.getRoles()).slice().sort((a, b) => b.rank - a.rank); // highest first
  const out = { created: [], skipped: [], left: [] };
  const ranks = { ...(s.ranks || {}) };
  const toMake = [];
  for (const r of groupRoles) {
    const name = String(r.name).trim().slice(0, 100);
    if ((r.rank === 0 && skip !== 'none') || (r.rank === 255 && skip === 'both')) {
      out.left.push(name);
      continue;
    }
    const mapped = ranks[String(r.rank)] && guild.roles.cache.get(ranks[String(r.rank)]);
    const same = guild.roles.cache.find((d) => d.id !== guild.id && d.name.trim().toLowerCase() === name.toLowerCase());
    if (mapped || same) {
      out.skipped.push(name);
      continue;
    }
    toMake.push({ rank: r.rank, name });
  }
  if (guild.roles.cache.size + toMake.length > 250) throw new UserError(`Discord allows 250 roles per server. Making ${toMake.length} more would go over.`);
  // New roles go in at the bottom, so making the highest rank first leaves them in rank order.
  for (const r of toMake) {
    const role = await guild.roles.create({ name: r.name, permissions: [], mentionable: false, hoist: s.createHoist === true, reason: `Roblox rank ${r.rank} (role sync, by ${by})` })
      .catch((err) => { throw new UserError(`Couldn't make the ${r.name} role: ${err.message}. ${out.created.length ? `Made so far: ${out.created.join(', ')}.` : ''}`); });
    ranks[String(r.rank)] = role.id;
    out.created.push(r.name);
  }
  if (out.created.length) ctx.addons.update('rolesync', { settings: { ranks } });
  return out;
}

module.exports = { syncMember, syncBatch, syncEverywhere, roleTargets, wantedNickname, createMissingRoles };
