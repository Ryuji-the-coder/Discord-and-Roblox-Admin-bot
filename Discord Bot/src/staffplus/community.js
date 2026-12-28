'use strict';

/** Polls, events with RSVP, notices with read receipts, staff of the month, rules and knowledge checks. */

const { UserError } = require('../errors');
const C = require('./common');
const { newId } = require('./store');

const { DAY, sp, esc } = C;
const LETTERS = ['🇦', '🇧', '🇨', '🇩', '🇪', '🇫', '🇬', '🇭', '🇮', '🇯'];

// ---------- London time ----------

/** UTC milliseconds for a wall-clock time in London. */
function londonTime(y, m, d, hh, mm) {
  let guess = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const p = C.londonParts(guess);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
    guess += Date.UTC(y, m - 1, d, hh, mm) - shown;
  }
  return guess;
}

/** "25/12 18:00", "25/12/2026 6pm", "today 18:00", "tomorrow 7pm", "sat 18:00" -> ms (UK time). */
function parseWhen(text, now = Date.now()) {
  const s = String(text || '').trim().toLowerCase();
  const tm = s.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/);
  if (!tm) throw new UserError('Add a time, e.g. "Sat 18:00" or "25/12 6pm" (UK time).');
  let hh = Number(tm[1]);
  const mm = Number(tm[2] || 0);
  if (tm[3] === 'pm' && hh < 12) hh += 12;
  if (tm[3] === 'am' && hh === 12) hh = 0;
  if (hh > 23 || mm > 59) throw new UserError("That time doesn't look right.");
  const day = s.slice(0, tm.index).trim();
  const today = C.londonParts(now);
  let y = today.y;
  let m = today.m;
  let d = today.d;
  const dm = day.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  if (!day || day === 'today') {
    // today
  } else if (day === 'tomorrow') {
    const t = C.londonParts(now + DAY);
    ({ y, m, d } = t);
  } else if (dm) {
    d = Number(dm[1]);
    m = Number(dm[2]);
    if (dm[3]) y = Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]);
    else if (londonTime(y, m, d, hh, mm) < now - DAY) y += 1;
  } else if (names.some((n) => day.startsWith(n))) {
    const want = names.findIndex((n) => day.startsWith(n));
    let ahead = (want - today.dow + 7) % 7;
    if (ahead === 0 && londonTime(y, m, d, hh, mm) < now) ahead = 7;
    ({ y, m, d } = C.londonParts(now + ahead * DAY));
  } else {
    throw new UserError('Write the day like "Sat", "today", "tomorrow" or "25/12".');
  }
  const at = londonTime(y, m, d, hh, mm);
  if (Number.isNaN(at) || m < 1 || m > 12 || d < 1 || d > 31 || C.londonParts(at).d !== d) throw new UserError("That date doesn't look right.");
  if (at < now) throw new UserError('That time has already passed.');
  if (at > now + 366 * DAY) throw new UserError("That's more than a year away.");
  return at;
}

// ---------- polls ----------

function makePoll(ctx, { question, options, hours = 24, anonymous = false, by, kind = 'poll', staffOnly = true }) {
  const q = String(question || '').trim().slice(0, 200);
  const opts = (Array.isArray(options) ? options : String(options || '').split('|')).map((o) => String(o).trim().slice(0, 60)).filter(Boolean);
  if (!q) throw new UserError('Write a question.');
  if (opts.length < 2) throw new UserError('Add at least 2 options, split with | like "Yes | No".');
  if (opts.length > 10) throw new UserError('Up to 10 options.');
  const h = Math.min(24 * 14, Math.max(1, Number(hours) || 24));
  const poll = { id: newId(), question: q, options: opts, votes: {}, anonymous: Boolean(anonymous), closesAt: Date.now() + h * 3600_000, closed: false, by: String(by || '').slice(0, 60), kind, staffOnly, created: Date.now() };
  sp(ctx).polls.push(poll);
  sp(ctx).save();
  return poll;
}

function pollCounts(poll) {
  const counts = poll.options.map(() => 0);
  for (const i of Object.values(poll.votes)) if (counts[i] !== undefined) counts[i] += 1;
  return counts;
}

function pollMessage(poll) {
  const counts = pollCounts(poll);
  const total = counts.reduce((a, b) => a + b, 0);
  const unix = Math.floor(poll.closesAt / 1000);
  const lines = poll.options.map((o, i) => {
    const pct = total ? Math.round((counts[i] / total) * 100) : 0;
    const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
    return `${LETTERS[i]} **${esc(o)}**\n\`${bar}\` ${counts[i]} (${pct}%)`;
  });
  const top = Math.max(...counts);
  const e = new C.EmbedBuilder()
    .setColor(poll.closed ? C.COLORS.neutral : C.COLORS.info)
    .setTitle(`${poll.kind === 'sotm' ? '🏆' : '📊'} ${poll.question}`.slice(0, 250))
    .setDescription(lines.join('\n').slice(0, 4000))
    .setFooter({ text: `${total} vote${total === 1 ? '' : 's'}${poll.anonymous ? ' · anonymous' : ''}` });
  if (poll.closed) e.addFields({ name: 'Result', value: total ? poll.options.filter((_, i) => counts[i] === top).map(esc).join(', ') : 'No votes' });
  else e.addFields({ name: 'Closes', value: `<t:${unix}:R>` });
  const buttons = poll.options.map((o, i) => C.btn(`ao|community|vote|${poll.id}.${i}`, o.slice(0, 70), C.ButtonStyle.Secondary, LETTERS[i]).setDisabled(poll.closed));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(C.row(...buttons.slice(i, i + 5)));
  return { embeds: [e], components: rows };
}

function vote(ctx, pollId, index, discordId, voterRoblox = null) {
  const poll = sp(ctx).polls.find((p) => p.id === pollId);
  if (!poll) throw new UserError('That poll no longer exists.');
  if (poll.closed || Date.now() > poll.closesAt) throw new UserError('That poll has closed.');
  if (!(index >= 0 && index < poll.options.length)) throw new UserError('Pick one of the options.');
  if (poll.kind === 'sotm' && poll.candidates && voterRoblox && Number(poll.candidates[index]) === Number(voterRoblox)) throw new UserError("You can't vote for yourself. 😄");
  const before = poll.votes[discordId];
  poll.votes[discordId] = index;
  sp(ctx).save();
  return { poll, changed: before !== undefined && before !== index, same: before === index };
}

async function closeDuePolls(ctx, client, now = Date.now()) {
  const closed = [];
  for (const poll of sp(ctx).polls) {
    if (poll.closed || now < poll.closesAt) continue;
    poll.closed = true;
    closed.push(poll);
    await C.editPosted(client, poll.channelId, poll.messageId, pollMessage(poll), { keep: 1440 });
    if (poll.kind === 'sotm') await announceSotm(ctx, client, poll).catch((err) => console.warn('[staff of the month]', err.message));
  }
  if (closed.length) sp(ctx).save();
  return closed;
}

// ---------- staff of the month ----------

async function startSotm(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!ctx.addons.enabled('community')) return null;
  const s = ctx.addons.settings('community');
  if (!s.staffOfMonth || !s.sotmChannelId) return null;
  const t = C.londonParts(now);
  if (t.d !== 1 || t.hh < 12) return null;
  const onceKey = `sotm:${ctx.guildId || 'main'}:${t.y}-${t.m}`;
  if (sp(ctx).posted[onceKey]) return null;
  // v52.2: wait for Roblox (until 6pm) rather than pick someone without the order numbers
  const orders = await require('../more/live').ordersByDay(root, 31, now).catch(() => null);
  if (orders && orders.failed && t.hh < 18) return null;
  if (!sp(ctx).once(onceKey)) return null;
  const { sessionsFor, kudosFor } = require('./people');
  const store = sp(ctx);
  const since = now - 31 * DAY;
  // Orders from the CafeExtras game script count too (1 point per 10 orders), when it's in the game
  const orderCount = new Map();
  if (orders) for (const x of orders.everyone || orders.staff || []) orderCount.set(Number(x.id), x.orders);
  const scored = Object.entries(store.roster)
    .filter(([, r]) => !r.left)
    .map(([k, r]) => ({ id: Number(k), name: r.name, score: sessionsFor(root, k, since).length + kudosFor(root, k, C.discordOf(root, k), since).length + Math.floor((orderCount.get(Number(k)) || 0) / 10) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  const month = new Date(now - 5 * DAY).toLocaleDateString('en-GB', { month: 'long', timeZone: 'Europe/London' });
  if (s.sotmMode === 'auto') { // picked automatically: the highest score wins (ties share it)
    if (!scored.length) return null;
    const top = scored.filter((x) => x.score === scored[0].score);
    const fake = { options: top.map((x) => x.name), candidates: top.map((x) => x.id), votes: {}, channelId: s.sotmChannelId, guildId: ctx.guildId || null, auto: true };
    top.forEach((x, i) => { fake.votes[`auto${i}`] = i; });
    return announceSotm(ctx, client, fake, `for ${month}`);
  }
  if (scored.length < 2) return null;
  const poll = makePoll(ctx, { question: `Staff of the month for ${month}: who went above and beyond?`, options: scored.map((x) => x.name), hours: 72, anonymous: true, by: 'Staff of the month', kind: 'sotm' });
  poll.candidates = scored.map((x) => x.id);
  const msg = await C.post(client, s.sotmChannelId, pollMessage(poll));
  if (!msg && t.hh < 23) {
    // v52.2: it wasn't posted: take the vote back and try again in 15 minutes (it used to be lost for the month)
    store.polls = store.polls.filter((p) => p !== poll);
    delete store.posted[onceKey];
    store.save();
    return null;
  }
  if (msg) {
    poll.channelId = msg.channelId || s.sotmChannelId;
    poll.messageId = msg.id;
  }
  poll.guildId = ctx.guildId || null;
  store.save();
  return poll;
}

async function announceSotm(ctx, client, poll, label = '') {
  const counts = poll.auto ? poll.options.map(() => 1) : pollCounts(poll);
  const top = Math.max(...counts);
  if (!top) return null;
  const winners = poll.options.map((name, i) => ({ name, id: poll.candidates ? poll.candidates[i] : null, n: counts[i] })).filter((w) => w.n === top);
  const root = C.rootOf(ctx);
  const sctx = poll.guildId && root.servers ? require('../servers').scopeCtx(root, poll.guildId) : root;
  const s = sctx.addons.settings('community');
  let points = '';
  let given = true;
  if (s.sotmPoints > 0 && root.cloud && root.cloud.configured) {
    const { giftPoints } = require('../addons/attendance');
    for (const w of winners) if (w.id) await giftPoints(root, w.id, s.sotmPoints, 'Staff of the month', { later: true }).catch((err) => { console.warn(`[staff of the month] Couldn't give points: ${err.message}`); given = false; });
    if (given) points = ` (+${s.sotmPoints} cafe points)`;
  }
  const mentions = winners.map((w) => C.discordOf(root, w.id)).filter(Boolean);
  await C.post(client, poll.channelId, {
    content: `🏆 **Staff of the month${label ? ` ${label}` : ''}:** ${winners.map((w) => { const d = C.discordOf(root, w.id); return d ? `<@${d}>` : `**${esc(w.name)}**`; }).join(' and ')}${points}! Thank you for everything you do. 💙`,
    allowedMentions: { users: mentions, parse: [] },
  }, { keep: 1440 });
  return winners;
}

// ---------- events ----------

function makeEvent(ctx, { title, at, details, by }) {
  const t = String(title || '').trim().slice(0, 100);
  if (!t) throw new UserError('Give the event a title.');
  const ev = { id: newId(), title: t, at, details: String(details || '').trim().slice(0, 1000), rsvp: {}, names: {}, by: String(by || '').slice(0, 60), reminded: false, created: Date.now() };
  sp(ctx).events.push(ev);
  sp(ctx).save();
  return ev;
}

const RSVP = { going: '✅ Going', maybe: '🤔 Maybe', no: "❌ Can't" };
function eventMessage(ev) {
  const by = (k) => Object.entries(ev.rsvp).filter(([, v]) => v === k).map(([id]) => `<@${id}>`);
  const unix = Math.floor(ev.at / 1000);
  const e = new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle(`📅 ${ev.title}`).setDescription(`<t:${unix}:F> (<t:${unix}:R>)${ev.details ? `\n\n${ev.details}` : ''}`);
  for (const [k, label] of Object.entries(RSVP)) {
    const list = by(k);
    e.addFields({ name: `${label} (${list.length})`, value: list.length ? list.join(' ').slice(0, 1000) : '—', inline: true });
  }
  const past = Date.now() > ev.at;
  return { embeds: [e], components: [C.row(...Object.entries(RSVP).map(([k, label]) => C.btn(`ao|community|rsvp|${ev.id}.${k}`, label.replace(/^\S+\s/, ''), k === 'going' ? C.ButtonStyle.Success : C.ButtonStyle.Secondary, label.split(' ')[0]).setDisabled(past)))], allowedMentions: { parse: [] } };
}

function rsvp(ctx, eventId, choice, discordId, name) {
  const ev = sp(ctx).events.find((e) => e.id === eventId);
  if (!ev) throw new UserError('That event no longer exists.');
  if (!RSVP[choice]) throw new UserError('Pick Going, Maybe or Can\'t.');
  if (Date.now() > ev.at) throw new UserError('That event has already started.');
  ev.rsvp[discordId] = choice;
  ev.names[discordId] = String(name || '').slice(0, 40);
  sp(ctx).save();
  return ev;
}

async function remindEvents(ctx, client, now = Date.now()) {
  let sent = 0;
  let due = 0;
  for (const ev of sp(ctx).events) {
    if (ev.reminded || ev.at < now || ev.at - now > 60 * 60_000) continue;
    ev.reminded = true;
    due += 1;
    const unix = Math.floor(ev.at / 1000);
    for (const [id, v] of Object.entries(ev.rsvp)) {
      if (v === 'no') continue;
      if (await C.dm(client, id, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle(`⏰ Starting soon: ${ev.title}`).setDescription(`<t:${unix}:t> (<t:${unix}:R>)${ev.details ? `\n\n${ev.details.slice(0, 500)}` : ''}`)] }, { keep: Math.max(1, Math.floor((ev.at - now) / 60_000)) })) sent += 1;
    }
    await C.editPosted(client, ev.channelId, ev.messageId, eventMessage(ev));
  }
  if (due) sp(ctx).save();
  return sent;
}

// ---------- notices with read receipts ----------

function makeNotice(ctx, { title, text, by }) {
  const t = String(title || '').trim().slice(0, 150);
  const body = String(text || '').replace(/\r/g, '').trim().slice(0, 3500);
  if (!t || !body) throw new UserError('Write a title and the notice.');
  const n = { id: newId(), title: t, text: body, at: Date.now(), by: String(by || '').slice(0, 60), readers: {} };
  sp(ctx).notices.push(n);
  sp(ctx).save();
  return n;
}

function noticeMessage(n) {
  const count = Object.keys(n.readers).length;
  return {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle(`📌 ${n.title}`).setDescription(n.text).setFooter({ text: `Read by ${count} · press the button once you've read it` })],
    components: [C.row(C.btn(`ao|community|read|${n.id}`, "I've read this", C.ButtonStyle.Primary, '👍'))],
  };
}

function markRead(ctx, noticeId, discordId) {
  const n = sp(ctx).notices.find((x) => x.id === noticeId);
  if (!n) throw new UserError('That notice no longer exists.');
  const first = !n.readers[discordId];
  if (first) {
    n.readers[discordId] = Date.now();
    sp(ctx).save();
  }
  return { notice: n, first };
}

/** Staff (from the roster, linked with /verify) who haven't pressed "I've read this". */
function unread(ctx, noticeId) {
  const root = C.rootOf(ctx);
  const n = sp(ctx).notices.find((x) => x.id === noticeId);
  if (!n) return [];
  return Object.entries(sp(ctx).roster)
    .filter(([, r]) => !r.left)
    .map(([k, r]) => ({ robloxId: Number(k), name: r.name, discordId: C.discordOf(root, k) }))
    .filter((p) => !p.discordId || !n.readers[p.discordId]);
}

// ---------- rules ----------

function setRules(ctx, text) {
  const list = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean).map((l) => l.slice(0, 500)).slice(0, 50);
  sp(ctx).rules = list;
  sp(ctx).save();
  return list;
}

function findRules(ctx, query) {
  const rules = sp(ctx).rules;
  const q = String(query || '').trim().toLowerCase();
  if (!q) return rules.map((text, i) => ({ n: i + 1, text }));
  if (/^\d+$/.test(q)) {
    const n = Number(q);
    return rules[n - 1] ? [{ n, text: rules[n - 1] }] : [];
  }
  const words = q.split(/\s+/);
  return rules.map((text, i) => ({ n: i + 1, text })).filter((r) => words.every((w) => r.text.toLowerCase().includes(w)));
}

// ---------- knowledge checks ----------

/** "Question? | right answer | wrong | wrong | why" (the first answer is the right one; they're shuffled). */
function setQuestions(ctx, text) {
  const out = [];
  const problems = [];
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split('|').map((x) => x.trim());
    const why = parts.length >= 4 && /^why\s*:/i.test(parts[parts.length - 1]) ? parts.pop().replace(/^why\s*:\s*/i, '') : '';
    if (parts.length < 3) {
      problems.push(`"${line.slice(0, 40)}" needs a question and at least 2 answers.`);
      continue;
    }
    const [q, ...answers] = parts;
    const existing = sp(ctx).questions.find((x) => x.q === q);
    out.push({ id: existing ? existing.id : newId(), q: q.slice(0, 250), answers: answers.slice(0, 4).map((a) => a.slice(0, 80)), correct: 0, why: why.slice(0, 300), asked: existing ? existing.asked || 0 : 0 });
  }
  sp(ctx).questions = out.slice(0, 200);
  sp(ctx).save();
  return { count: out.length, problems };
}

function questionsText(ctx) {
  return sp(ctx).questions.map((x) => `${x.q} | ${x.answers.join(' | ')}${x.why ? ` | why: ${x.why}` : ''}`).join('\n');
}

async function askQuestion(ctx, client, now = Date.now(), force = false) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('knowledge')) return null;
  const s = root.addons.settings('knowledge');
  if (!s.quizChannelId) return null;
  const store = sp(ctx);
  if (!store.questions.length) return null;
  let undo = null;
  if (!force) {
    const t = C.londonParts(now);
    if (String(t.dow) !== String(s.quizDay) || t.time < s.quizTime) return null;
    if (!store.once(`quiz:${t.date}`)) return null;
    undo = `quiz:${t.date}`;
  }
  const pick = [...store.questions].sort((a, b) => (a.asked || 0) - (b.asked || 0) || Math.random() - 0.5)[0];
  pick.asked = (pick.asked || 0) + 1;
  const order = pick.answers.map((_, i) => i).sort(() => Math.random() - 0.5);
  const log = { qid: pick.id, at: now, order, answered: {} };
  const msg = await C.post(client, s.quizChannelId, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('🧠 Knowledge check').setDescription(`${esc(pick.q)}\n\n${order.map((i, n) => `${LETTERS[n]} ${esc(pick.answers[i])}`).join('\n')}`).setFooter({ text: 'Only you see if you got it right.' })],
    components: [C.row(...order.map((i, n) => C.btn(`ao|knowledge|ans|${pick.id}.${n}.${now.toString(36)}`, pick.answers[i].slice(0, 70), C.ButtonStyle.Secondary, LETTERS[n])))],
  });
  if (!msg && undo && C.londonParts(now).hh < 23) {
    // v52.2: it wasn't posted: ask again in 5 minutes instead of skipping the week
    pick.asked -= 1;
    delete store.posted[undo];
    store.save();
    return null;
  }
  if (msg) {
    log.channelId = msg.channelId;
    log.messageId = msg.id;
  }
  store.askedLog.push(log);
  store.save();
  return { question: pick, posted: Boolean(msg) };
}

function answer(ctx, qid, n, stamp, discordId) {
  const store = sp(ctx);
  const q = store.questions.find((x) => x.id === qid);
  const log = store.askedLog.find((l) => l.qid === qid && l.at.toString(36) === stamp);
  if (!q || !log) throw new UserError('That question is no longer available.');
  if (log.answered[discordId] !== undefined) throw new UserError('You already answered this one.');
  const picked = log.order[n];
  const right = picked === q.correct;
  log.answered[discordId] = n;
  const a = store.answers[discordId] || (store.answers[discordId] = { right: 0, wrong: 0 });
  if (right) a.right += 1;
  else a.wrong += 1;
  a.last = Date.now();
  store.save();
  return { right, correct: q.answers[q.correct], why: q.why };
}

module.exports = {
  londonTime, parseWhen, makePoll, pollCounts, pollMessage, vote, closeDuePolls, startSotm, announceSotm,
  makeEvent, eventMessage, rsvp, remindEvents, RSVP, makeNotice, noticeMessage, markRead, unread,
  setRules, findRules, setQuestions, questionsText, askQuestion, answer, LETTERS,
};
