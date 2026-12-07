'use strict';

/**
 * Add-on: join request screening. Every 5 minutes, looks at the group's join
 * requests: accepts accounts that are old enough and not on the watchlist, and
 * declines or flags the rest (flagged ones are left for staff, and posted once).
 */

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../util');

const DAY = 86_400_000;

/** How old a Roblox account is, in whole days (null if unknown). */
async function accountAgeDays(ctx, userId, now) {
  const u = await ctx.roblox.getUserById(userId).catch(() => null);
  const t = u && u.created ? Date.parse(u.created) : NaN;
  return Number.isFinite(t) ? Math.floor((now - t) / DAY) : null;
}

/** What to do with one request: 'accept' | 'decline' | 'flag' | 'wait', and why. */
async function decide(ctx, s, r, now) {
  if (ctx.watchlist && ctx.watchlist.has(r.id)) {
    const w = ctx.watchlist.get(r.id);
    return { what: s.watchlisted === 'decline' ? 'decline' : 'flag', why: `on the watchlist${w && w.reason ? ` (${w.reason})` : ''}` };
  }
  const age = await accountAgeDays(ctx, r.id, now);
  if (age === null) return { what: 'flag', why: "couldn't check how old the account is" };
  if (age < s.minDays) return { what: s.young === 'decline' ? 'decline' : 'flag', why: `account is ${age} day${age === 1 ? '' : 's'} old (needs ${s.minDays})`, age };
  return { what: s.accept ? 'accept' : 'wait', why: `account is ${age} days old`, age };
}

async function screenJoins(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('joinscreen')) return null;
  const s = ctx.addons.settings('joinscreen');
  const { requests } = await ctx.roblox.listJoinRequests(50);
  const flaggedBefore = ctx.addonState.get('joinFlagged', []) || [];
  const flagged = [];
  const done = { accepted: [], declined: [], newlyFlagged: [] };
  for (const r of requests) {
    if (!r.id) continue;
    const d = await decide(ctx, s, r, now);
    try {
      if (d.what === 'accept') {
        await ctx.roblox.acceptJoinRequest(r.id);
        done.accepted.push({ ...r, why: d.why });
        if (ctx.history) ctx.history.add(r.id, { action: 'Join request accepted', details: `Automatically: ${d.why}`, name: r.name, moderatorId: 'joinscreen', moderatorTag: 'Join screening' });
      } else if (d.what === 'decline') {
        await ctx.roblox.declineJoinRequest(r.id);
        done.declined.push({ ...r, why: d.why });
        if (ctx.history) ctx.history.add(r.id, { action: 'Join request declined', details: `Automatically: ${d.why}`, name: r.name, moderatorId: 'joinscreen', moderatorTag: 'Join screening' });
      } else if (d.what === 'flag') {
        const old = flaggedBefore.find((x) => String(x.id) === String(r.id));
        flagged.push({ id: r.id, name: r.name, why: d.why, at: old ? old.at : now });
        if (!old) done.newlyFlagged.push({ ...r, why: d.why });
      }
    } catch (err) {
      console.warn(`[join screening] ${r.name}: ${err.message}`);
    }
  }
  ctx.addonState.set('joinFlagged', flagged);

  // One message for what happened this time
  const lines = [
    ...done.accepted.map((r) => `✅ Accepted **@${r.name}** · ${r.why}`),
    ...done.declined.map((r) => `❌ Declined **@${r.name}** · ${r.why}`),
  ];
  if (lines.length && client && ctx.config.logChannelId) {
    const ch = await client.channels.fetch(ctx.config.logChannelId).catch(() => null);
    if (ch && typeof ch.send === 'function') {
      const e = new EmbedBuilder().setColor(COLORS.info).setTitle('Join requests checked').setDescription(lines.join('\n').slice(0, 4000)).setTimestamp();
      await ch.send({ embeds: [e] }).catch(() => {});
    }
  }
  if (done.newlyFlagged.length && client) {
    const id = s.channelId || ctx.config.logChannelId;
    const ch = id ? await client.channels.fetch(id).catch(() => null) : null;
    if (ch && typeof ch.send === 'function') {
      const e = new EmbedBuilder()
        .setColor(COLORS.warn)
        .setTitle(`Join request${done.newlyFlagged.length === 1 ? '' : 's'} to check`)
        .setDescription(`${done.newlyFlagged.map((r) => `⚠️ **@${r.name}** (https://www.roblox.com/users/${r.id}/profile) · ${r.why}`).join('\n')}\n\nAccept or decline in the group's join requests (or with /acceptjoin).`.slice(0, 4000))
        .setTimestamp();
      await ch.send({ embeds: [e] }).catch(() => {});
    }
  }
  return { ...done, flagged };
}

module.exports = { screenJoins, decide, accountAgeDays };
