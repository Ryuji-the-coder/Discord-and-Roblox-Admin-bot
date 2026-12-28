'use strict';

/**
 * Weekly owner report, ticket reminders, the upcoming shifts board, stat channels,
 * double points events, the public status page, the uptime check and "my data".
 */

const { UserError } = require('../errors');
const C = require('../staffplus/common');
const { ms } = require('./store');

const { esc, DAY } = C;
const WEEK = 7 * DAY;

// ---------------------------------------------------------------- weekly owner report

/** v50: problems for the weekly report (Roblox login, game checks, two copies, backups, updates, quiet staff). */
function weeklyProblems(root, now = Date.now()) {
  const out = [];
  const st = (k) => (root.addonState && typeof root.addonState.get === 'function' ? root.addonState.get(k, null) : null);
  const h = st('health');
  if (h && h.cookie === false) out.push('The Roblox login (cookie) isn\'t working: group commands use it.');
  if (h && h.apikey === false) out.push('The Roblox API key isn\'t working: game commands need it.');
  const g = st('gamewatch');
  if (g && Array.isArray(g.problems) && g.problems.length) out.push(`The game health check found ${g.problems.length} problem${g.problems.length === 1 ? '' : 's'}.`);
  const copy = st('backupCopy');
  if (copy && copy.ok === false) out.push(`Backups couldn't be copied off this computer${copy.error ? ` (${String(copy.error).slice(0, 80)})` : ''}.`);
  const check = st('backupCheck');
  if (check && check.ok === false) out.push('The monthly backup check found a problem.');
  try {
    const c = require('../features/copies').watch.state;
    if (c.others && c.others.length) out.push('Two copies of the bot are running from the same folder.');
    if (c.icloud) out.push(c.icloud);
  } catch { /* fine */ }
  try {
    const u = require('../big/restart').lastUpdate(now);
    if (u && u.state === 'rolledback') out.push(`The update to ${u.to} couldn't start, so the bot went back to ${u.from}.`);
  } catch { /* fine */ }
  return out;
}

async function weeklyReport(ctx, client, now = Date.now(), force = false) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('weeklyreport')) return null;
  const s = root.addons.settings('weeklyreport');
  const t = C.londonParts(now);
  if (!force && (String(t.dow) !== String(s.day) || t.time < s.time || ms(ctx).done[`weekly:${t.date}`])) return null;
  // v52.2: Roblox isn't answering: wait for the member count (until 3 hours after the set time) instead of sending "?"
  let noRoblox = false;
  const info = await root.roblox.getGroupInfo().catch((err) => { noRoblox = require('../outbox').notAnswering(err); return null; });
  if (!force) {
    const [h, m] = String(s.time).split(':').map(Number);
    if (noRoblox && t.hh * 60 + t.mm < h * 60 + m + 180) return null;
    if (!ms(ctx).once(`weekly:${t.date}`)) return null;
  }
  const since = now - WEEK;
  const lines = [];
  // Members
  const guild = client && client.guilds ? client.guilds.cache.get(String(root.config.serverId)) : null;
  const snaps = ms(ctx).weekly.snapshots;
  const last = snaps[snaps.length - 1];
  // v50.1: a count Roblox or Discord didn't send is left out (it used to stop the whole report)
  const known = (n) => (Number.isFinite(n) ? n : null);
  const snap = { at: now, groupMembers: info ? known(info.memberCount) : null, discordMembers: guild ? known(guild.memberCount) : null };
  const diff = (a, b) => (a !== null && b !== null && a !== undefined && b !== undefined ? `${a - b >= 0 ? '+' : ''}${(a - b).toLocaleString('en-GB')}` : 'new');
  lines.push(`**👥 Group members:** ${snap.groupMembers !== null ? snap.groupMembers.toLocaleString('en-GB') : '?'} (${last ? diff(snap.groupMembers, last.groupMembers) : 'first report'})`);
  if (snap.discordMembers !== null) lines.push(`**💬 Discord members:** ${snap.discordMembers.toLocaleString('en-GB')} (${last ? diff(snap.discordMembers, last.discordMembers) : 'first report'})`);
  snaps.push(snap);
  // Staff time
  const sessions = (root.sessionLog ? root.sessionLog.items : []).filter((x) => x.at >= since);
  const minutes = {};
  for (const x of sessions) for (const [, a] of Object.entries(x.attendance || {})) minutes[a.name] = (minutes[a.name] || 0) + (a.minutes || 0);
  const staffNames = new Set(Object.values((root.staffplus && root.staffplus.roster) || {}).filter((r) => !r.left).map((r) => r.name));
  const staffMinutes = Object.entries(minutes).filter(([n]) => !staffNames.size || staffNames.has(n)).sort((a, b) => b[1] - a[1]);
  const totalHours = Math.round(staffMinutes.reduce((t, [, m]) => t + m, 0) / 60);
  lines.push(`**☕ Sessions:** ${sessions.length} · **staff hours:** ${totalHours}`);
  if (staffMinutes.length) lines.push(`**🏆 Top staff:** ${staffMinutes.slice(0, 5).map(([n, m]) => `${esc(n)} (${Math.round(m / 60)}h)`).join(', ')}`);
  // Moderation
  const hist = root.history ? Object.values(root.history.data || {}).flat().filter((h) => h.at >= since) : [];
  const count = (re) => hist.filter((h) => re.test(h.action || '')).length;
  lines.push(`**🛡️ Moderation:** ${count(/strike given/i)} strikes · ${count(/\bbanned\b/i)} bans · ${count(/\bkicked\b/i)} kicks · ${count(/^(?!.*undone).*(promot|demot|rank)/i)} rank changes`);
  // Tickets
  if (root.tickets && root.tickets.items) {
    const opened = root.tickets.items.filter((x) => x.created >= since);
    const closed = opened.filter((x) => x.closedAt);
    const avg = closed.length ? Math.round(closed.reduce((a, x) => a + (x.closedAt - x.created), 0) / closed.length / 3600_000) : null;
    lines.push(`**🎫 Tickets:** ${opened.length} opened · ${closed.length} closed${avg !== null ? ` · ${avg}h to close on average` : ''} · ${root.tickets.items.filter((x) => x.status === 'open').length} still open`);
  }
  // Sales
  if (root.addons.enabled('sales')) {
    const { owner } = require('../extras');
    const sum = owner.salesSummary(root, now);
    lines.push(`**💰 Sales:** ${sum.week.robux.toLocaleString('en-GB')} Robux from ${sum.week.count} sales`);
  }
  // Orders (from the CafeExtras game script)
  const orders = await require('./live').ordersByDay(ctx, 7, now).catch(() => null);
  if (orders && orders.days.some((d) => d.paid)) {
    const total = orders.days.reduce((t, d) => t + d.paid, 0);
    const best = orders.days.reduce((a, d) => (d.paid > a.paid ? d : a));
    lines.push(`**☕ Orders:** ${total.toLocaleString('en-GB')} this week (busiest ${best.day.slice(8, 10)}/${best.day.slice(5, 7)}: ${best.paid})${orders.top.length ? ` · top: ${orders.top.slice(0, 3).map((t) => `${esc(t.name)} ${t.orders}`).join(', ')}` : ''}`);
  }
  // Busiest dashboard accounts
  if (typeof root.activitySummary === 'function') {
    const busy = root.activitySummary(since);
    if (busy.length) lines.push(`**🖥️ Staff accounts:** ${busy.slice(0, 5).map((b) => `${esc(b.who)} ${b.count}${b.failed ? ` (${b.failed} failed)` : ''}`).join(', ')}`);
  }
  // v50: anything that needs fixing
  const problems = weeklyProblems(root, now);
  lines.push(problems.length ? `\n**⚠️ Needs a look:**\n${problems.map((p) => `• ${p}`).join('\n')}` : '\n**✅ Nothing needs fixing.**');
  ms(ctx).save();
  const e = new C.EmbedBuilder().setColor(problems.length ? C.COLORS.warn : C.COLORS.info).setTitle(`📊 Your week on the team`).setDescription(lines.join('\n')).setFooter({ text: `${C.dayText(since)} to ${C.dayText(now)}` });
  const ids = new Set(String(s.extraIds || '').split(/[\s,]+/).filter((x) => /^\d{15,25}$/.test(x)));
  if (typeof root.ownerDiscordId === 'function' && root.ownerDiscordId()) ids.add(root.ownerDiscordId());
  let sent = 0;
  for (const id of ids) if (await C.dm(client, id, { embeds: [e] }, { keep: 1440 })) sent += 1;
  return { sent, text: lines.join('\n') };
}

// ---------------------------------------------------------------- ticket reminders

async function nudgeTickets(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('ticketnudge') || !root.tickets || !root.tickets.items) return [];
  const s = root.addons.settings('ticketnudge');
  const store = ms(ctx);
  const nudged = [];
  for (const tk of root.tickets.items) {
    if (tk.status !== 'open' || !tk.channelId) continue;
    if (now - (store.nudged[tk.id] || 0) < s.hours * 3600_000) continue;
    const ch = client && client.channels ? await client.channels.fetch(tk.channelId).catch(() => null) : null;
    if (!ch || !ch.messages) continue;
    const msgs = await ch.messages.fetch({ limit: 20 }).catch(() => null);
    if (!msgs) continue;
    const list = [...msgs.values()].filter((m) => !(m.author && m.author.bot)).sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    const lastAny = list[0];
    const lastAt = lastAny ? lastAny.createdTimestamp : tk.created;
    let failed = false;
    const waitingOnStaff = !lastAny || lastAny.author.id === tk.discordId;
    if (!waitingOnStaff || now - lastAt < s.hours * 3600_000) continue;
    const hours = Math.floor((now - lastAt) / 3600_000);
    await ch.send({ content: s.roleId ? `<@&${s.roleId}>` : undefined, embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setDescription(`⏰ This ticket has been waiting for a staff reply for **${hours} hour${hours === 1 ? '' : 's'}**.`)], allowedMentions: { roles: s.roleId ? [s.roleId] : [], parse: [] } }).catch((err) => { failed = require('../outbox').notAnswering(err); });
    if (failed) continue; // v52.2: Discord isn't answering: remind them next time instead of skipping it
    store.nudged[tk.id] = now;
    nudged.push(tk.id);
  }
  if (nudged.length) store.save();
  return nudged;
}

// ---------------------------------------------------------------- upcoming shifts board

function boardText(ctx, now = Date.now()) {
  const root = C.rootOf(ctx);
  const slots = (root.schedule ? root.schedule.upcoming(now) : []).filter((x) => x.at - now < 7 * DAY).slice(0, 20);
  if (!slots.length) return 'No shifts or trainings booked for the next 7 days.';
  const name = (p) => (p ? esc(p.name) : '**open**');
  return slots.map((x) => {
    const unix = Math.floor(x.at / 1000);
    const helpers = (x.helpers || []).map(name);
    const open = Math.max(0, (x.helperSpots || 0) - helpers.length);
    return `**${x.type === 'training' ? '📚 Training' : '☕ Shift'}** <t:${unix}:F> (<t:${unix}:R>)\nHost: ${name(x.host)} · Co-host: ${name(x.cohost)}${x.helperSpots ? ` · Helpers: ${[...helpers, ...Array(open).fill('**open**')].join(', ')}` : ''}`;
  }).join('\n\n').slice(0, 4000);
}

async function updateBoard(ctx, client, now = Date.now()) {
  if (!ctx.addons.enabled('shiftboard')) return null;
  const s = ctx.addons.settings('shiftboard');
  const gid = ctx.guildId || ctx.config.serverId;
  const store = ms(ctx);
  const b = store.boards[gid] || {};
  const payload = { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('📅 Coming up this week').setDescription(boardText(ctx, now)).setFooter({ text: 'Claim a spot with /claim · updates by itself' }).setTimestamp(now)] };
  if (b.messageId && b.channelId === s.channelId) {
    const r = await C.editPosted(client, b.channelId, b.messageId, payload);
    if (r) return 'edited';
    if (r === null) return null; // v52.2: Discord isn't answering: try again next time, don't post a second board
  }
  const msg = await C.post(client, s.channelId, payload);
  if (!msg) return null;
  store.boards[gid] = { channelId: s.channelId, messageId: msg.id };
  store.save();
  return 'posted';
}

// ---------------------------------------------------------------- stat channels

async function updateStatChannels(ctx, client, guild) {
  if (!ctx.addons.enabled('statchannels') || !guild) return [];
  const s = ctx.addons.settings('statchannels');
  const root = C.rootOf(ctx);
  const info = await root.roblox.getGroupInfo().catch(() => null);
  const values = {
    members: guild.memberCount,
    group: info ? info.memberCount : null,
    boosts: guild.premiumSubscriptionCount || 0,
  };
  const done = [];
  for (const [key, field, fmt] of [['members', 'membersChannelId', s.membersFormat], ['group', 'groupChannelId', s.groupFormat], ['boosts', 'boostsChannelId', s.boostsFormat]]) {
    const id = s[field];
    if (!id || values[key] === null || values[key] === undefined) continue;
    const name = String(fmt || '{count}').replace(/\{count\}/gi, Number(values[key]).toLocaleString('en-GB')).slice(0, 100);
    const ch = await client.channels.fetch(id).catch(() => null);
    if (ch && ch.name !== name && typeof ch.setName === 'function') {
      await ch.setName(name, 'Stat channel').catch(() => {});
      done.push(name);
    }
  }
  return done;
}

// ---------------------------------------------------------------- double points

const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** "sat 18:00-22:00 x2", "every day 19:00-20:00 x1.5" -> [{ days, from, to, x, label }] */
function parseEvents(text) {
  const out = [];
  const problems = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim().toLowerCase();
    if (!line) continue;
    const m = line.match(/^(.*?)\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*x\s*(\d+(?:\.\d+)?)\s*$/);
    if (!m) {
      problems.push(`"${raw.trim().slice(0, 40)}" should look like: sat 18:00-22:00 x2`);
      continue;
    }
    const dayPart = m[1].trim();
    let days = [];
    if (!dayPart || /every|daily|all/.test(dayPart)) days = [0, 1, 2, 3, 4, 5, 6];
    else if (/weekend/.test(dayPart)) days = [0, 6];
    else if (/weekday/.test(dayPart)) days = [1, 2, 3, 4, 5];
    else days = Object.entries(DAYS).filter(([k]) => dayPart.includes(k)).map(([, v]) => v);
    const x = Number(m[4]);
    const pad = (v) => v.padStart(5, '0');
    if (!days.length || !(x > 1 && x <= 5)) {
      problems.push(`"${raw.trim().slice(0, 40)}": pick days and a boost from x1.1 to x5.`);
      continue;
    }
    if (pad(m[2]) === pad(m[3]) || pad(m[2]) > '23:59' || pad(m[3]) > '23:59') {
      problems.push(`"${raw.trim().slice(0, 40)}": check the times (00:00 to 23:59, and not the same twice).`);
      continue;
    }
    out.push({ days, from: pad(m[2]), to: pad(m[3]), x, label: `${raw.trim()}` });
  }
  return { events: out, problems };
}

/** The boost right now: { x, until, label } or null. A one-off boost (from /doublepoints) wins. */
function currentBoost(ctx, now = Date.now()) {
  const root = C.rootOf(ctx);
  const store = ms(ctx);
  const one = store.points.oneOff;
  if (one && one.until > now) return { x: one.x, until: one.until, label: one.label || `x${one.x} points` };
  if (!root.addons.enabled('doublepoints')) return null;
  const { events } = parseEvents(root.addons.settings('doublepoints').schedule);
  const t = C.londonParts(now);
  for (const e of events) {
    const overnight = e.to < e.from; // v52.2: "fri 22:00-02:00" runs into Saturday (it used to never start)
    const evening = e.days.includes(t.dow) && t.time >= e.from && (overnight || t.time < e.to);
    const morning = overnight && e.days.includes((t.dow + 6) % 7) && t.time < e.to;
    if (!evening && !morning) continue;
    const [hh, mm] = e.to.split(':').map(Number);
    const { londonTime } = require('../staffplus/community');
    return { x: e.x, until: londonTime(t.y, t.m, t.d + (evening && overnight ? 1 : 0), hh, mm), label: `x${e.x} points` };
  }
  return null;
}

const POINTS_STORE = 'AdminBot_Events'; // must match PointsAndRanks in the game

/** Tells the games the current boost, and announces it when it starts. */
async function syncBoost(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  const boost = currentBoost(ctx, now);
  const store = ms(ctx);
  const key = boost ? `${boost.x}:${boost.until}` : 'none';
  const cloudOn = Boolean(root.cloud && root.cloud.configured);
  const fresh = store.points.activeKey !== key;
  if (!fresh && !(cloudOn && (store.points.untold || []).length)) return boost;
  if (fresh) {
    store.points.activeKey = key;
    store.points.untold = cloudOn ? require('../extras/community').universes(root).map(String) : [];
    store.save();
  }
  if (cloudOn) {
    // v52.2: a game that didn't get it is told again every minute (it used to be announced but never switched on, or stay on)
    const left = [];
    for (const u of store.points.untold || []) {
      try {
        await root.cloud.setDataStoreValue(u, POINTS_STORE, 'boost', boost ? { x: boost.x, until: Math.floor(boost.until / 1000), label: boost.label } : { x: 1, until: 0 });
      } catch (err) {
        if (fresh) console.warn(`[double points] ${err.message}`);
        if (require('../outbox').notAnswering(err)) left.push(u);
      }
    }
    if (left.length !== (store.points.untold || []).length) {
      store.points.untold = left;
      store.save();
    }
  }
  if (!fresh) return boost;
  if (cloudOn) {
    if (boost) await root.cloud.publish({ action: 'announce', text: `🎉 ${boost.label} is on now until ${new Date(boost.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}!` }).catch(() => {});
  }
  if (boost && root.addons.enabled('doublepoints')) {
    const s = root.addons.settings('doublepoints');
    if (s.channelId) await C.post(client, s.channelId, { content: s.roleId ? `<@&${s.roleId}>` : undefined, embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle(`🎉 ${boost.label} is on!`).setDescription(`Every shift point and cafe point earned in the game counts **${boost.x}×** until <t:${Math.floor(boost.until / 1000)}:t> (<t:${Math.floor(boost.until / 1000)}:R>).`)], allowedMentions: { roles: s.roleId ? [s.roleId] : [], parse: [] } }, { keep: Math.max(1, Math.min(60, Math.floor((boost.until - now) / 120_000))) });
  }
  return boost;
}

// ---------------------------------------------------------------- status page and uptime check

async function statusData(ctx, now = Date.now()) {
  const root = C.rootOf(ctx);
  const { universes } = require('../extras/community');
  let players = 0;
  const games = [];
  for (const u of universes(root)) {
    const g = await root.roblox.getGame(u).catch(() => null);
    if (g) {
      players += g.playing || 0;
      games.push({ name: g.name, playing: g.playing || 0, url: g.rootPlaceId ? `https://www.roblox.com/games/${g.rootPlaceId}` : null });
    }
  }
  const s = root.addons.settings('statuspage');
  const next = (root.schedule ? root.schedule.upcoming(now) : []).filter((x) => x.type === 'shift').slice(0, 3).map((x) => x.at);
  const info = await root.roblox.getGroupInfo().catch(() => null);
  const boost = currentBoost(ctx, now);
  return { name: s.title || (info && info.name) || 'Our group', open: players > 0, players, games, nextShifts: next, groupMembers: info ? info.memberCount : null, discordInvite: s.discordInvite || '', boost: boost ? boost.label : null, message: s.message || '', updated: now };
}

function statusPage(d) {
  const e = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="120"><title>${e(d.name)}</title>
<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#16131f;color:#f1eefc;display:grid;place-items:center;min-height:100vh}main{width:min(560px,92vw);padding:28px;background:#221d31;border-radius:20px;box-shadow:0 20px 60px #0008}h1{margin:0 0 4px;font-size:1.6rem}.state{display:inline-block;margin:10px 0 18px;padding:6px 14px;border-radius:999px;font-weight:700}.open{background:#1f5f3a;color:#b8f5cf}.closed{background:#4a2630;color:#ffc5d0}.row{display:flex;justify-content:space-between;padding:10px 0;border-top:1px solid #ffffff14}.muted{color:#a99fc4;font-size:.9rem}a{color:#c9b5ff}.boost{background:#5b3d00;color:#ffe2a6;padding:10px 14px;border-radius:12px;margin-bottom:14px}.btn{display:inline-block;margin-top:16px;padding:10px 16px;background:#6c4dd6;color:#fff;border-radius:12px;text-decoration:none;font-weight:600}</style></head>
<body><main><h1>☕ ${e(d.name)}</h1><span class="state ${d.open ? 'open' : 'closed'}">${d.open ? `Open · ${d.players} playing` : 'Quiet right now'}</span>
${d.boost ? `<div class="boost">🎉 ${e(d.boost)} right now!</div>` : ''}${d.message ? `<p>${e(d.message)}</p>` : ''}
${d.games.map((g) => `<div class="row"><span>${g.url ? `<a href="${e(g.url)}" rel="noopener">${e(g.name)}</a>` : e(g.name)}</span><span>${g.playing} playing</span></div>`).join('')}
${d.groupMembers ? `<div class="row"><span>Group members</span><span>${d.groupMembers.toLocaleString('en-GB')}</span></div>` : ''}
<div class="row"><span>Next shifts</span><span>${d.nextShifts.length ? d.nextShifts.map((t) => e(when(t))).join('<br>') : 'None booked yet'}</span></div>
${d.discordInvite && /^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(d.discordInvite) ? `<a class="btn" href="${e(d.discordInvite)}" rel="noopener">Join our Discord</a>` : ''}
<p class="muted">Updated ${e(when(d.updated))} (UK time). Refreshes every 2 minutes.</p></main></body></html>`;
}

/** For an uptime checker: 200 if the bot is healthy, 503 if Discord or Roblox isn't working. */
function healthCheck(ctx, client) {
  const root = C.rootOf(ctx);
  const discord = Boolean(client && typeof client.isReady === 'function' ? client.isReady() : client);
  const h = root.addonState && typeof root.addonState.get === 'function' ? root.addonState.get('health') : null;
  const robloxOk = !(h && h.cookie === false);
  return { ok: discord && robloxOk, discord, roblox: robloxOk, at: new Date().toISOString() };
}

// ---------------------------------------------------------------- my data

function myData(ctx, discordId) {
  const root = C.rootOf(ctx);
  const id = String(discordId);
  const link = C.linkOf(root, id);
  const ex = root.extras || null;
  const sp = root.staffplus || null;
  const mo = ms(ctx);
  const out = [];
  if (link) out.push(`**Linked Roblox account:** ${esc(link.name)} (kept: it's how ranks and bans work)`);
  if (ex && ex.birthdays[id]) out.push(`**Birthday:** ${ex.birthdays[id].d}/${ex.birthdays[id].m}`);
  const lv = Object.values(mo.levels).map((g) => g[id]).filter(Boolean);
  if (lv.length) out.push(`**Chat level:** ${lv.map((u) => `level ${u.level} (${u.xp} XP)`).join(', ')}`);
  if (ex) {
    const reviews = ex.reviews.filter((r) => r.userId === id && !r.removed).length;
    if (reviews) out.push(`**Reviews:** ${reviews}`);
  }
  if (sp && link && sp.people[String(link.robloxId)]) {
    const p = sp.people[String(link.robloxId)];
    const bits = [p.languages && p.languages.length ? `languages ${p.languages.join(', ')}` : '', p.timezone ? `time zone ${p.timezone}` : '', p.availability ? 'availability' : '', p.oncall ? 'on call' : ''].filter(Boolean);
    if (bits.length) out.push(`**Staff directory:** ${bits.join(', ')}`);
  }
  const reminders = mo.reminders.filter((r) => r.userId === id && !r.done).length;
  if (reminders) out.push(`**Reminders:** ${reminders}`);
  return out;
}

/** Deletes the optional things (not moderation records). */
function forgetMe(ctx, discordId) {
  const root = C.rootOf(ctx);
  const id = String(discordId);
  const link = C.linkOf(root, id);
  const removed = [];
  if (root.extras && root.extras.birthdays[id]) {
    delete root.extras.birthdays[id];
    removed.push('birthday');
  }
  if (root.extras) {
    let n = 0;
    for (const r of root.extras.reviews) if (r.userId === id && !r.removed) { r.removed = true; r.text = '(removed)'; n += 1; }
    if (n) removed.push('reviews');
    root.extras.save();
  }
  const mo = ms(ctx);
  for (const g of Object.values(mo.levels)) if (g[id]) { delete g[id]; if (!removed.includes('chat level')) removed.push('chat level'); }
  const before = mo.reminders.length;
  mo.reminders = mo.reminders.filter((r) => r.userId !== id);
  if (mo.reminders.length !== before) removed.push('reminders');
  mo.save();
  if (root.staffplus && link && root.staffplus.people[String(link.robloxId)]) {
    const p = root.staffplus.people[String(link.robloxId)];
    if (['languages', 'timezone', 'availability', 'oncall'].some((k) => p[k] !== undefined)) {
      for (const k of ['languages', 'timezone', 'availability', 'oncall']) delete p[k];
      root.staffplus.save();
      removed.push('staff directory details');
    }
  }
  return removed;
}

module.exports = {
  weeklyProblems, weeklyReport, nudgeTickets, boardText, updateBoard, updateStatChannels, parseEvents, currentBoost, syncBoost, POINTS_STORE, statusData, statusPage, healthCheck, myData, forgetMe };
