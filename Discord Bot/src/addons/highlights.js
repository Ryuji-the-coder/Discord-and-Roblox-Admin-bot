'use strict';

/** Add-on: weekly highlights post (and the weekly quota report from the attendance add-on). */

const { EmbedBuilder, escapeMarkdown } = require('discord.js');
const { COLORS } = require('../util');

const WEEK = 7 * 86_400_000;
const medal = (i) => ['🥇', '🥈', '🥉'][i] || `${i + 1}.`;

/** The weekly highlights embed. */
async function buildHighlights(ctx, client, now = Date.now()) {
  const since = now - WEEK;
  const e = new EmbedBuilder()
    .setColor(COLORS.info)
    .setTitle('☕ This week\'s highlights')
    .setDescription(`${new Date(since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} to ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`)
    .setTimestamp(now);

  const hosts = ctx.sessionLog ? ctx.sessionLog.topHosts(7, now).slice(0, 5) : [];
  const sessions = ctx.sessionLog ? ctx.sessionLog.items.filter((x) => x.at >= since).length : 0;
  e.addFields({ name: `Top hosts (${sessions} session${sessions === 1 ? '' : 's'} this week)`, value: hosts.length ? hosts.map((h, i) => `${medal(i)} **${escapeMarkdown(h.name)}**: ${h.shift} shift${h.shift === 1 ? '' : 's'}, ${h.training} training`).join('\n') : 'Nobody hosted this week.' });

  if (ctx.addons.enabled('attendance')) {
    try {
      const { weeklyReport } = require('./attendance');
      const r = await weeklyReport(ctx, now);
      const top = r.rows.filter((x) => x.minutes > 0).sort((a, b) => b.minutes - a.minutes).slice(0, 5);
      e.addFields({ name: 'Most time on shift', value: top.length ? top.map((x, i) => `${medal(i)} **${escapeMarkdown(x.name)}**: ${Math.floor(x.minutes / 60)}h ${x.minutes % 60}m over ${x.sessions} session${x.sessions === 1 ? '' : 's'}`).join('\n') : 'No attendance recorded this week.' });
    } catch (err) {
      e.addFields({ name: 'Most time on shift', value: `Couldn't work it out: ${err.message}`.slice(0, 1000) });
    }
  }

  if (ctx.cloud && ctx.cloud.configured && ctx.config.universeId) {
    try {
      const { moreLists } = require('../dashboardData');
      const board = await moreLists(ctx, client, 'points', {});
      const top = board.rows.slice(0, 5);
      if (top.length) e.addFields({ name: 'Top cafe points', value: top.map((x, i) => `${medal(i)} **${escapeMarkdown(x.name)}**: ${x.text.replace(/^#\d+ · /, '')}`).join('\n') });
    } catch {
      // points are optional
    }
  }

  // Leaderboard extras (v35): most orders (CafeExtras game script), most kudos, top chat levels
  const s = ctx.addons.settings('highlights');
  if (s.orders !== false) {
    const orders = await require('../more/live').ordersByDay(ctx, 7, now).catch(() => null);
    if (orders && orders.top && orders.top.length) e.addFields({ name: 'Most orders', value: orders.top.slice(0, 5).map((x, i) => `${medal(i)} **${escapeMarkdown(x.name || String(x.id))}**: ${x.orders} order${x.orders === 1 ? '' : 's'}`).join('\n') });
  }
  if (s.kudos !== false) {
    try {
      const store = require('../staffplus/common').sp(ctx);
      const count = new Map();
      for (const k of store.kudos || []) if (k.at >= since) count.set(k.toName || k.to, (count.get(k.toName || k.to) || 0) + 1);
      const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (top.length) e.addFields({ name: 'Most kudos', value: top.map(([name, n], i) => `${medal(i)} **${escapeMarkdown(/^\d+$/.test(String(name)) ? `<@${name}>` : String(name))}**: ${n}`).join('\n') });
    } catch {
      // kudos are optional
    }
  }

  const promos = [];
  for (const [, list] of Object.entries(ctx.history ? ctx.history.data : {})) {
    for (const h of list) {
      if (h.at < since || !h.at) continue;
      const isPromo = /^promoted/i.test(h.action || '') || (/rank (changed|claimed)/i.test(h.action || '') && /→/.test(h.details || ''));
      if (!isPromo) continue;
      const m = /→\s*([^(·]+)/.exec(h.details || '');
      promos.push({ name: h.name, to: m ? m[1].trim() : null, at: h.at });
    }
  }
  promos.sort((a, b) => b.at - a.at);
  e.addFields({ name: `Promotions (${promos.length})`, value: promos.length ? promos.slice(0, 10).map((p) => `🎉 **${escapeMarkdown(p.name || 'someone')}**${p.to ? ` → ${escapeMarkdown(p.to)}` : ''}`).join('\n') + (promos.length > 10 ? `\n…and ${promos.length - 10} more` : '') : 'No promotions this week.' });
  e.setFooter({ text: 'Thanks to everyone who worked this week!' });
  return e;
}

/** The weekly quota report embed (attendance add-on). */
async function buildQuotaReport(ctx, now = Date.now()) {
  const { weeklyReport } = require('./attendance');
  const r = await weeklyReport(ctx, now);
  const short = r.rows.filter((x) => x.status === 'short');
  const leave = r.rows.filter((x) => x.status === 'leave');
  const met = r.rows.filter((x) => x.status === 'met');
  const list = (rows, f) => (rows.length ? rows.map(f).join('\n').slice(0, 1000) : 'Nobody');
  return new EmbedBuilder()
    .setColor(short.length ? COLORS.warn : COLORS.ok)
    .setTitle(`Weekly quota: ${met.length} met, ${short.length} short, ${leave.length} on leave`)
    .setDescription(r.quota ? `Quota: ${r.quota} session${r.quota === 1 ? '' : 's'} (hosted, or in game for ${r.minMinutes}+ minutes) in the last 7 days.${r.partial ? '\nSome ranks have over 100 members, so the list may be incomplete.' : ''}` : 'No quota is set (attendance add-on).')
    .addFields(
      { name: `Short (${short.length})`, value: list(short, (x) => `• ${escapeMarkdown(x.name)} (${x.roleName}): ${x.sessions}/${r.quota}`) },
      { name: `On leave (${leave.length})`, value: list(leave, (x) => `• ${escapeMarkdown(x.name)}`) },
      { name: `Met (${met.length})`, value: list(met, (x) => `• ${escapeMarkdown(x.name)}: ${x.sessions}`) },
    )
    .setTimestamp(now);
}

/** Is it the chosen day and time (UK) right now? */
function isDue(day, time, now = Date.now()) {
  const t = require('../staffplus/common').londonParts(now); // v52.2: always UK time, even if the computer's clock is set to somewhere else
  return String(t.dow) === String(day) && t.time >= String(time).padStart(5, '0');
}

/** Posts the weekly highlights (and quota report) once, at the chosen day and time. */
async function checkWeekly(ctx, client, now = Date.now(), { force = false } = {}) {
  if (!ctx.addons.enabled('highlights') && !force) return false;
  const s = ctx.addons.settings('highlights');
  const today = new Date(now).toDateString();
  const key = ctx.guildId ? `highlightsLast:${ctx.guildId}` : 'highlightsLast'; // one per server
  if (!force && (!isDue(s.day, s.time, now) || ctx.addonState.get(key) === today)) return false;
  // v52.2: the quota report needs Roblox. If it isn't answering, wait (until 11pm) instead of losing the report
  const at = ctx.addons.settings('attendance');
  const outbox = require('../outbox');
  let quota = null;
  if (!ctx.guildId && ctx.addons.enabled('attendance') && at.reportChannelId) { // shared: main server only
    try {
      quota = await buildQuotaReport(ctx, now);
    } catch (err) {
      if (!force && outbox.notAnswering(err) && require('../staffplus/common').londonParts(now).hh < 23) return false;
      console.warn(`[weekly highlights] No quota report: ${err.message}`);
    }
  }
  if (!force) ctx.addonState.set(key, today);
  if (!s.channelId || !client) return false;
  // v52.2: if Discord isn't answering, it's kept and posted when it is
  const before = outbox.waiting();
  const posted = await outbox.send(client, 'post', s.channelId, { embeds: [await buildHighlights(ctx, client, now)] }, { keepMinutes: 1440 });
  if (!posted && outbox.waiting() === before) return false;
  if (quota) await outbox.send(client, 'post', at.reportChannelId, { embeds: [quota] }, { keepMinutes: 1440 });
  return true;
}

module.exports = { buildHighlights, buildQuotaReport, checkWeekly, isDue };
