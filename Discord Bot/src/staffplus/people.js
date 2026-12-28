'use strict';

/**
 * Staff care: next-rank checklist, personal stats, burnout guard, anniversaries,
 * kudos, mentors and onboarding, the staff directory and the staff roster.
 */

const { UserError } = require('../errors');
const C = require('./common');
const { newId } = require('./store');

const { DAY, sp, esc, plural } = C;
const WEEK = 7 * DAY;

// ---------- numbers about one person ----------

/** Sessions this person counted for (attended long enough, or hosted), newest first. */
function sessionsFor(ctx, robloxId, since = 0) {
  const root = C.rootOf(ctx);
  const min = root.addons.settings('attendance').minMinutes;
  const id = Number(robloxId);
  const out = [];
  for (const s of root.sessionLog ? root.sessionLog.items : []) {
    if (s.at < since) continue;
    const a = s.attendance && s.attendance[id];
    const hosted = Boolean(s.host && Number(s.host.id) === id);
    if (hosted || (a && a.minutes >= min)) out.push({ at: s.startsAt || s.at, type: s.type, hosted, minutes: a ? a.minutes : 0 });
  }
  return out.reverse();
}

function kudosFor(ctx, robloxId, discordId, since = 0) {
  return sp(ctx).kudos.filter((k) => k.at >= since && ((robloxId && Number(k.toRoblox) === Number(robloxId)) || (discordId && k.to === String(discordId))));
}

function activeStrikes(ctx, robloxId, days = null, now = Date.now()) {
  const root = C.rootOf(ctx);
  const expire = root.addons.enabled('modtools') ? root.addons.settings('modtools').strikeDays : 0;
  const list = root.strikes ? root.strikes.list(robloxId) : [];
  return list.filter((s) => (!expire || now - s.at < expire * DAY) && (!days || now - s.at < days * DAY));
}

/** Weeks (of the last n) in which this person met the quota. */
function quotaWeeks(ctx, robloxId, n = 4, now = Date.now()) {
  const quota = C.rootOf(ctx).addons.settings('attendance').weeklyQuota;
  if (!quota) return { met: n, of: n, quota: 0 };
  const list = sessionsFor(ctx, robloxId, now - n * WEEK);
  let met = 0;
  for (let w = 0; w < n; w++) {
    const from = now - (w + 1) * WEEK;
    const to = now - w * WEEK;
    if (list.filter((s) => s.at >= from && s.at < to).length >= quota) met += 1;
  }
  return { met, of: n, quota };
}

/** When they got their current rank (last approved promotion, or first seen at it by the bot). */
function rankSince(ctx, robloxId, rank) {
  const root = C.rootOf(ctx);
  const promo = root.promotions ? root.promotions.items.filter((p) => Number(p.robloxId) === Number(robloxId) && p.status === 'approved' && Number(p.toRank) === Number(rank)).sort((a, b) => (b.decidedAt || b.created) - (a.decidedAt || a.created))[0] : null;
  if (promo) return { at: promo.decidedAt || promo.created, sure: true };
  const r = sp(ctx).roster[String(robloxId)];
  if (r && Number(r.rank) === Number(rank) && r.rankSince) return { at: r.rankSince, sure: !r.guess };
  return null;
}

// ---------- next rank checklist ----------

/** "60: days=14, quotaweeks=2, trainings=Cashier+Kitchen, maxstrikes=0, kudos=3" -> { 60: {...} } */
function parseRequirements(text) {
  const out = {};
  const problems = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^\[?\s*(\d{1,3})\s*\]?\s*[:=]\s*(.+)$/);
    if (!m) {
      problems.push(`"${line.slice(0, 40)}" should start with a rank number and a colon.`);
      continue;
    }
    const need = {};
    for (const part of m[2].split(/[,;]/)) {
      const [k, v] = part.split('=').map((x) => (x || '').trim());
      const key = k.toLowerCase().replace(/[\s_-]/g, '');
      if (!key) continue;
      if (key === 'trainings' || key === 'training') need.trainings = v.split(/[+&/]/).map((x) => x.trim()).filter(Boolean);
      else if (['days', 'quotaweeks', 'maxstrikes', 'kudos', 'sessions', 'hosted'].includes(key) && /^\d+$/.test(v)) need[key] = Number(v);
      else if (key === 'note' || key === 'other') need.note = v.slice(0, 200);
      else problems.push(`Rank ${m[1]}: didn't understand "${part.trim().slice(0, 30)}".`);
    }
    out[Number(m[1])] = need;
  }
  return { needs: out, problems };
}

/**
 * The checklist for someone's next rank:
 * { current: {rank,name}, next: {rank,name}|null, items: [{ label, have, need, ok }], ready, note }
 */
async function nextRankChecklist(ctx, robloxId, now = Date.now()) {
  const root = C.rootOf(ctx);
  const membership = await root.roblox.getMembership(robloxId).catch(() => null);
  if (!membership) throw new UserError("That account isn't in the group.");
  // Only ranks the bot can actually give (below its own rank)
  const bot = await root.roblox.getBotStanding().catch(() => null);
  const top = bot && bot.rank ? bot.rank : 255;
  const roles = (await root.roblox.getRoles()).filter((r) => r.rank > 0 && r.rank < 255 && r.rank < top).sort((a, b) => a.rank - b.rank);
  const current = { rank: membership.rank, name: membership.roleName || (roles.find((r) => r.rank === membership.rank) || {}).name || `Rank ${membership.rank}` };
  const nextRole = roles.find((r) => r.rank > membership.rank);
  if (!nextRole) return { current, next: null, items: [], ready: false, note: "You're at the top rank the bot can give. 🎉" };
  const { needs } = parseRequirements(root.addons.settings('staffcare').requirements);
  const need = needs[nextRole.rank];
  const next = { rank: nextRole.rank, name: nextRole.name };
  if (!need) return { current, next, items: [], ready: false, note: 'Your managers haven\'t set what this rank needs yet. Ask a manager what they look for.' };

  const items = [];
  if (need.days) {
    const since = rankSince(ctx, robloxId, membership.rank);
    const have = since ? Math.floor((now - since.at) / DAY) : 0;
    items.push({ label: `${need.days} days at ${current.name}`, have: since ? `${have} day${have === 1 ? '' : 's'}${since.sure ? '' : ' (counted since the bot started tracking)'}` : 'unknown', ok: have >= need.days });
  }
  if (need.quotaweeks) {
    const q = quotaWeeks(ctx, robloxId, 4, now);
    items.push({ label: `Meet the weekly quota in ${need.quotaweeks} of the last 4 weeks`, have: `${q.met} of 4`, ok: q.met >= need.quotaweeks });
  }
  if (need.sessions) {
    const n = sessionsFor(ctx, robloxId, now - 30 * DAY).length;
    items.push({ label: `${need.sessions} shifts or trainings in 30 days`, have: String(n), ok: n >= need.sessions });
  }
  if (need.hosted) {
    const n = sessionsFor(ctx, robloxId, now - 30 * DAY).filter((s) => s.hosted).length;
    items.push({ label: `Host ${plural(need.hosted, 'session')} in 30 days`, have: String(n), ok: n >= need.hosted });
  }
  for (const t of need.trainings || []) {
    const has = root.training ? root.training.has(robloxId, t) : false;
    items.push({ label: `${t} training`, have: has ? 'passed' : 'not yet', ok: has });
  }
  if (need.maxstrikes !== undefined) {
    const n = activeStrikes(ctx, robloxId, 30, now).length;
    items.push({ label: need.maxstrikes ? `No more than ${plural(need.maxstrikes, 'strike')} in 30 days` : 'No strikes in 30 days', have: String(n), ok: n <= need.maxstrikes });
  }
  if (need.kudos) {
    const n = kudosFor(ctx, robloxId, C.discordOf(root, robloxId), now - 30 * DAY).length;
    items.push({ label: `${plural(need.kudos, 'kudos')} from other staff in 30 days`, have: String(n), ok: n >= need.kudos });
  }
  return { current, next, items, ready: items.length > 0 && items.every((i) => i.ok), note: need.note || '' };
}

function checklistText(c) {
  if (!c.next || !c.items.length) return c.note;
  const lines = c.items.map((i) => `${i.ok ? '✅' : '⬜'} ${i.label} · **${i.have}**`);
  if (c.note) lines.push(`📝 ${c.note}`);
  lines.push('', c.ready ? '🎉 You meet everything listed. A manager still decides, but you could ask about a promotion.' : 'Keep going, you\'ve got this.');
  return lines.join('\n');
}

// ---------- my stats ----------

function myStats(ctx, robloxId, discordId, now = Date.now()) {
  const root = C.rootOf(ctx);
  const week = sessionsFor(ctx, robloxId, now - WEEK);
  const month = sessionsFor(ctx, robloxId, now - 30 * DAY);
  const all = sessionsFor(ctx, robloxId, 0);
  const store = sp(ctx);
  const quiz = store.answers[String(discordId)] || { right: 0, wrong: 0 };
  return {
    week: { sessions: week.length, hosted: week.filter((s) => s.hosted).length, minutes: Math.round(week.reduce((t, s) => t + s.minutes, 0)) },
    month: { sessions: month.length, hosted: month.filter((s) => s.hosted).length, minutes: Math.round(month.reduce((t, s) => t + s.minutes, 0)) },
    total: all.length,
    quota: root.addons.settings('attendance').weeklyQuota,
    kudos: { month: kudosFor(ctx, robloxId, discordId, now - 30 * DAY).length, total: kudosFor(ctx, robloxId, discordId, 0).length },
    trainings: root.training ? root.training.list(robloxId).map((t) => t.training) : [],
    strikes: activeStrikes(ctx, robloxId, null, now).length,
    noShows: store.noShows.filter((n) => Number(n.robloxId) === Number(robloxId) && n.at > now - 30 * DAY).length,
    quiz,
    streak: dayStreak(ctx, robloxId, now),
  };
}

/** Days in a row (London dates, up to today or yesterday) with a shift worked. */
function dayStreak(ctx, robloxId, now = Date.now()) {
  const days = new Set(sessionsFor(ctx, robloxId, now - 60 * DAY).map((s) => C.londonParts(s.at).date));
  let n = 0;
  let t = now;
  if (!days.has(C.londonParts(t).date)) t -= DAY; // today not worked yet: count from yesterday
  while (days.has(C.londonParts(t).date)) {
    n += 1;
    t -= DAY;
  }
  return n;
}

// ---------- burnout guard ----------

async function checkBurnout(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('staffcare')) return [];
  const s = root.addons.settings('staffcare');
  if (!s.burnoutDays && !s.burnoutHours) return [];
  const store = sp(ctx);
  const flagged = [];
  const people = new Map();
  for (const x of root.sessionLog ? root.sessionLog.items : []) {
    if (x.at < now - WEEK) continue;
    for (const [id, a] of Object.entries(x.attendance || {})) people.set(Number(id), a.name);
    if (x.host && x.host.id) people.set(Number(x.host.id), x.host.name);
  }
  for (const [id, name] of people) {
    // Only staff, once the staff roster is known
    const r = store.roster[String(id)];
    if (Object.keys(store.roster).length && (!r || r.left)) continue;
    const streak = dayStreak(ctx, id, now);
    const minutes = sessionsFor(ctx, id, now - WEEK).reduce((t, x) => t + x.minutes, 0);
    const hours = Math.round(minutes / 6) / 10;
    const why = [];
    if (s.burnoutDays && streak >= s.burnoutDays) why.push(`${streak} days in a row`);
    if (s.burnoutHours && hours >= s.burnoutHours) why.push(`${hours} hours on shifts this week`);
    if (!why.length) continue;
    const week = Math.floor(now / WEEK);
    if (!store.once(`burnout:${id}:${week}`)) continue;
    flagged.push({ id, name, why });
    const discordId = C.discordOf(root, id);
    await C.dm(client, discordId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('Thank you for all your work 💙').setDescription(`You've worked ${why.join(' and ')}. That's amazing, but please remember to take breaks too. The cafe will still be here tomorrow! If you need time off, \`/loa request\` is there for you.`)] }, { keep: 1440 });
    await C.tellManagers(ctx, client, `Burnout check: ${name}`, `**${esc(name)}** has worked ${why.join(' and ')}. They've had a friendly DM about taking breaks. Maybe check in with them too.`, C.COLORS.info);
  }
  return flagged;
}

// ---------- roster: new staff, leavers, anniversaries ----------

/** Updates the saved staff list. Returns { joined, left }. Runs hourly. */
async function updateRoster(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!['staffcare', 'mentors', 'modtools', 'shifttools'].some((a) => root.addons.enabled(a))) return { joined: [], left: [] };
  const { staffList } = require('../addons/attendance');
  const list = await staffList(root, { fresh: true });
  const store = sp(ctx);
  const first = !store.posted['roster-init'];
  const joined = [];
  const left = [];
  const seen = new Set();
  for (const p of list) {
    const k = String(p.id);
    seen.add(k);
    const r = store.roster[k];
    if (!r) {
      store.roster[k] = { name: p.name, rank: p.rank, roleName: p.roleName, firstSeen: now, rankSince: now, seen: now, guess: first };
      if (!first) joined.push(p);
    } else {
      if (r.left) {
        delete r.left;
        if (!first) joined.push(p);
      }
      if (Number(r.rank) !== p.rank) {
        r.rank = p.rank;
        r.rankSince = now;
        r.guess = false;
      }
      r.name = p.name;
      r.roleName = p.roleName;
      r.seen = now;
    }
  }
  if (!list.partial) {
    for (const [k, r] of Object.entries(store.roster)) {
      if (seen.has(k) || r.left) continue;
      r.left = now;
      if (!first) left.push({ id: Number(k), name: r.name, roleName: r.roleName });
    }
  }
  if (first) store.posted['roster-init'] = now;
  store.save();
  for (const p of joined) await welcomeNewStaff(ctx, client, p).catch((err) => console.warn('[mentors]', err.message));
  for (const p of left) await askExitFeedback(ctx, client, p).catch(() => {});
  return { joined, left };
}

/** Anniversaries: 1, 3, 6 months, then every year. */
async function checkAnniversaries(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('staffcare')) return [];
  const channelId = root.addons.settings('staffcare').celebrateChannelId;
  if (!channelId) return [];
  const store = sp(ctx);
  const out = [];
  const today = C.londonParts(now);
  for (const [k, r] of Object.entries(store.roster)) {
    if (r.left) continue;
    const person = store.people[k] || {};
    const since = person.staffSince || (r.guess ? null : r.firstSeen);
    if (!since) continue;
    const s = C.londonParts(since);
    let months = (today.y - s.y) * 12 + (today.m - s.m);
    const lastDay = new Date(Date.UTC(today.y, today.m, 0)).getUTCDate(); // v52.2: joined on the 31st? In a shorter month it's the last day
    if (today.d !== Math.min(s.d, lastDay) || months <= 0) continue;
    if (!(months === 1 || months === 3 || months === 6 || months % 12 === 0)) continue;
    if (!store.once(`anniv:${k}:${months}`)) continue;
    const words = months % 12 === 0 ? plural(months / 12, 'year') : plural(months, 'month');
    const d = C.discordOf(root, k);
    out.push({ id: Number(k), name: r.name, words });
    await C.post(client, channelId, {
      content: `🎉 Happy **${words}** on the staff team, ${d ? `<@${d}>` : `**${esc(r.name)}**`}! Thank you for everything you do at the cafe.`,
      allowedMentions: { users: d ? [d] : [], parse: [] },
    }, { keep: 720 });
  }
  return out;
}

// ---------- kudos ----------

function giveKudos(ctx, { from, fromName, to, toName, reason }, now = Date.now()) {
  if (String(from) === String(to)) throw new UserError("You can't give kudos to yourself, but nice try. 😄");
  const store = sp(ctx);
  const today = store.kudos.filter((k) => k.from === String(from) && now - k.at < DAY).length;
  if (today >= 5) throw new UserError('You can give up to 5 kudos a day. Save some for tomorrow!');
  if (store.kudos.some((k) => k.from === String(from) && k.to === String(to) && now - k.at < 6 * 3600_000)) throw new UserError('You already thanked them recently.');
  const link = C.linkOf(C.rootOf(ctx), to);
  const item = { id: newId(), from: String(from), fromName, to: String(to), toName, toRoblox: link ? link.robloxId : null, reason: String(reason).replace(/\s+/g, ' ').trim().slice(0, 300), at: now };
  store.kudos.push(item);
  store.save();
  return item;
}

function kudosBoard(ctx, days = 7, now = Date.now()) {
  const counts = new Map();
  for (const k of sp(ctx).kudos) {
    if (k.at < now - days * DAY) continue;
    const c = counts.get(k.to) || { discordId: k.to, name: k.toName, count: 0 };
    c.count += 1;
    counts.set(k.to, c);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 10);
}

// ---------- mentors and onboarding ----------

const ONBOARDING = [
  ['verify', 'Link your Roblox account with /verify'],
  ['rules', 'Read the staff rules (/rule)'],
  ['mentor', 'Say hi to your mentor'],
  ['shift', 'Work your first shift'],
  ['training', 'Pass your first training'],
];

function onboardingStatus(ctx, robloxId) {
  const root = C.rootOf(ctx);
  const m = sp(ctx).mentors[String(robloxId)] || null;
  const checks = (m && m.checks) || {};
  const done = {
    verify: Boolean(C.discordOf(root, robloxId)),
    rules: Boolean(checks.rules),
    mentor: Boolean(checks.mentor) || !m || !m.mentorId,
    shift: sessionsFor(ctx, robloxId, 0).length > 0,
    training: root.training ? root.training.list(robloxId).length > 0 : false,
  };
  return { mentor: m, items: ONBOARDING.map(([key, label]) => ({ key, label, ok: done[key] })) };
}

/** Picks the mentor with the fewest current mentees. */
function pickMentor(ctx, menteeId) {
  const root = C.rootOf(ctx);
  const s = root.addons.settings('mentors');
  const store = sp(ctx);
  const recent = Date.now() - 60 * DAY;
  const load = new Map();
  for (const m of Object.values(store.mentors)) if (m.mentorId && m.at > recent) load.set(String(m.mentorId), (load.get(String(m.mentorId)) || 0) + 1);
  const choices = Object.entries(store.roster)
    .filter(([k, r]) => !r.left && k !== String(menteeId) && r.rank >= (s.mentorMinRank || 1))
    .map(([k, r]) => ({ id: Number(k), name: r.name, load: load.get(k) || 0, away: root.loa ? root.loa.activeFor(Number(k), Date.now(), Date.now()) : null }))
    .filter((c) => !c.away && s.mentorMinRank > 0);
  choices.sort((a, b) => a.load - b.load || Math.random() - 0.5);
  return choices[0] || null;
}

function setMentor(ctx, menteeId, menteeName, mentor) {
  const store = sp(ctx);
  const prev = store.mentors[String(menteeId)] || {};
  store.mentors[String(menteeId)] = { ...prev, menteeName, mentorId: mentor ? Number(mentor.id) : null, mentorName: mentor ? mentor.name : '', at: Date.now(), checks: prev.checks || {} };
  store.save();
  return store.mentors[String(menteeId)];
}

async function welcomeNewStaff(ctx, client, p) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('mentors')) return null;
  const s = root.addons.settings('mentors');
  if (s.newMaxRank && p.rank > s.newMaxRank) return null;
  const mentor = s.autoPair ? pickMentor(ctx, p.id) : null;
  const m = setMentor(ctx, p.id, p.name, mentor);
  const menteeDiscord = C.discordOf(root, p.id);
  const mentorDiscord = mentor ? C.discordOf(root, mentor.id) : null;
  const list = onboardingStatus(ctx, p.id).items.map((i) => `${i.ok ? '✅' : '⬜'} ${i.label}`).join('\n');
  if (menteeDiscord) {
    await C.dm(client, menteeDiscord, {
      embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle('Welcome to the staff team! ☕').setDescription(`${mentor ? `Your mentor is **${esc(mentor.name)}**${mentorDiscord ? ` (<@${mentorDiscord}>)` : ''}. They're there to help with any questions.\n\n` : ''}Your first steps:\n${list}\n\nType \`/staff onboarding\` any time to see your progress.`)],
      components: [C.row(C.btn(`ao|mentors|rules|${p.id}`, "I've read the rules", C.ButtonStyle.Primary), ...(mentor ? [C.btn(`ao|mentors|met|${p.id}`, "I've said hi to my mentor", C.ButtonStyle.Secondary)] : []))],
    });
  }
  if (mentorDiscord) {
    await C.dm(client, mentorDiscord, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle("You're a mentor! 🌱").setDescription(`**${esc(p.name)}** just joined the staff team as ${esc(p.roleName || 'staff')}${menteeDiscord ? ` (<@${menteeDiscord}>)` : ''}. Could you say hi and help them with their first shift?`)] });
  }
  return m;
}

async function askExitFeedback(ctx, client, p) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('modtools') || !root.addons.settings('modtools').exitFeedback) return false;
  const d = C.discordOf(root, p.id);
  if (!d) return false;
  return C.dm(client, d, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.neutral).setTitle('Thanks for your time on the team').setDescription("You're no longer on the staff team. If you have a minute, we'd love to know how it went, what was good and what we could do better. It's completely optional.")],
    components: [C.row(C.btn(`ao|modtools|exit|${p.id}`, 'Share feedback', C.ButtonStyle.Primary))],
  });
}

// ---------- directory ----------

const LANG = (s) => String(s).trim().toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function setLanguages(ctx, robloxId, name, text) {
  const list = [...new Set(String(text).split(/[,/]+/).map(LANG).filter((x) => x && x.length <= 25))].slice(0, 8);
  const p = sp(ctx).person(robloxId, name);
  p.languages = list;
  sp(ctx).save();
  return list;
}

function setTimezone(ctx, robloxId, name, text) {
  const tz = String(text).trim();
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
  } catch {
    throw new UserError('Use a time zone name like Europe/London, America/New_York or Australia/Sydney.');
  }
  sp(ctx).person(robloxId, name).timezone = tz;
  sp(ctx).save();
  return tz;
}

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function setAvailability(ctx, robloxId, name, { days, from, to, note }) {
  const picked = String(days || '').toLowerCase().includes('every') ? [0, 1, 2, 3, 4, 5, 6] : String(days || '').toLowerCase().includes('weekend') ? [0, 6] : String(days || '').toLowerCase().includes('weekday') ? [1, 2, 3, 4, 5] : DAY_NAMES.map((d, i) => (String(days || '').toLowerCase().includes(d) ? i : -1)).filter((i) => i >= 0);
  if (!picked.length) throw new UserError('Days: write them like "Mon, Wed, Sat", "weekends", "weekdays" or "every day".');
  const t = (v) => {
    const m = String(v || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!m) throw new UserError('Times look like 18:00 or 6pm (UK time).');
    let h = Number(m[1]) % 24;
    if (m[3] && m[3].toLowerCase() === 'pm' && h < 12) h += 12;
    if (m[3] && m[3].toLowerCase() === 'am' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
  };
  const p = sp(ctx).person(robloxId, name);
  p.availability = { days: picked, from: t(from), to: t(to), note: String(note || '').slice(0, 100) };
  sp(ctx).save();
  return p.availability;
}

function availabilityText(a) {
  if (!a) return 'not set';
  const days = a.days.length === 7 ? 'Every day' : a.days.map((d) => DAY_NAMES[d][0].toUpperCase() + DAY_NAMES[d].slice(1)).join(', ');
  return `${days}, ${a.from}–${a.to} UK${a.note ? ` (${a.note})` : ''}`;
}

/** Is this person usually free at this time (London time)? */
function freeAt(a, ms) {
  if (!a) return false;
  const t = C.londonParts(ms);
  if (!a.days.includes(t.dow)) return false;
  return a.from <= a.to ? t.time >= a.from && t.time <= a.to : t.time >= a.from || t.time <= a.to;
}

function whoSpeaks(ctx, language) {
  const want = LANG(language);
  return Object.entries(sp(ctx).people)
    .filter(([k, p]) => (p.languages || []).some((l) => l.toLowerCase().startsWith(want.toLowerCase())) && !(sp(ctx).roster[k] || {}).left)
    .map(([k, p]) => ({ robloxId: Number(k), name: p.name || (sp(ctx).roster[k] || {}).name || k, languages: p.languages }));
}

/** Staff who are usually free at this time, have no clash and aren't on leave (smart rota suggestions). */
function suggestForSlot(ctx, slot) {
  const root = C.rootOf(ctx);
  const store = sp(ctx);
  const taken = new Set([slot.host, slot.cohost, ...(slot.helpers || [])].filter(Boolean).map((p) => String(p.id || p.name)));
  const out = [];
  for (const [k, p] of Object.entries(store.people)) {
    const r = store.roster[k];
    if (!r || r.left || taken.has(k)) continue;
    if (!freeAt(p.availability, slot.at)) continue;
    if (root.loa && root.loa.activeFor(Number(k), slot.at, slot.at)) continue;
    const recent = sessionsFor(ctx, k, Date.now() - 14 * DAY).length;
    const noShows = store.noShows.filter((n) => n.robloxId === Number(k) && n.at > Date.now() - 30 * DAY).length;
    out.push({ robloxId: Number(k), name: p.name || r.name, rank: r.rank, recent, noShows, canHost: !root.training || !root.training.requireToHost || root.training.has(k, root.training.requireToHost) });
  }
  // People who haven't worked much lately first (spreads the work), reliable people first
  out.sort((a, b) => a.noShows - b.noShows || a.recent - b.recent || b.rank - a.rank);
  return out.slice(0, 8);
}

module.exports = {
  sessionsFor, kudosFor, activeStrikes, quotaWeeks, rankSince, parseRequirements, nextRankChecklist, checklistText, myStats, dayStreak,
  checkBurnout, updateRoster, checkAnniversaries, giveKudos, kudosBoard, ONBOARDING, onboardingStatus, pickMentor, setMentor, welcomeNewStaff,
  askExitFeedback, setLanguages, setTimezone, setAvailability, availabilityText, freeAt, whoSpeaks, suggestForSlot, DAY_NAMES,
};
