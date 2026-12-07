'use strict';

/** Dashboard: the Staff hub page (v25). GET /api/hub, POST /api/hub { op, ... }. */

const { UserError } = require('../errors');
const sp = require('../staffplus');

const { people, shifts, community, mod, C } = sp;
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const DAY = 86_400_000;

function need(env, ...perms) {
  if (!perms.some((p) => env.can(env.account, p))) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
}

function overview(env) {
  const { ctx } = env;
  const root = C.rootOf(ctx);
  const store = C.sp(ctx);
  const on = Object.fromEntries([...sp.ADDONS].map((a) => [a, C.on(ctx, a)]));
  const now = Date.now();
  const nameOf = (robloxId) => (store.roster[String(robloxId)] || store.people[String(robloxId)] || {}).name || String(robloxId);
  const out = { on, canEdit: env.can(env.account, 'ranks') || env.can(env.account, 'accounts') };

  // Staff directory and mentors
  out.staff = Object.entries(store.roster)
    .filter(([, r]) => !r.left)
    .map(([k, r]) => {
      const p = store.people[k] || {};
      const m = store.mentors[k];
      return {
        robloxId: Number(k), name: r.name, rank: r.rank, roleName: r.roleName || '',
        languages: p.languages || [], timezone: p.timezone || '', availability: p.availability ? people.availabilityText(p.availability) : '', oncall: Boolean(p.oncall),
        mentor: m && m.mentorName ? m.mentorName : '', mentorId: m ? m.mentorId : null,
        staffSince: p.staffSince || (r.guess ? null : r.firstSeen) || null, linked: Boolean(C.discordOf(root, k)),
        kudos: people.kudosFor(ctx, k, C.discordOf(root, k), now - 30 * DAY).length,
        noShows: store.noShows.filter((n) => n.robloxId === Number(k) && n.at > now - 30 * DAY).length,
      };
    })
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
  out.rosterReady = Boolean(store.posted['roster-init']);

  out.kudos = { board: people.kudosBoard(ctx, 7), recent: store.kudos.slice(-15).reverse().map((k) => ({ at: k.at, from: k.fromName, to: k.toName, reason: k.reason })) };
  out.suggestions = store.suggestions.slice(-60).reverse().map((x) => ({ id: x.id, n: x.n, text: x.text, at: x.at, votes: x.votes.length, status: x.status, reply: x.reply, by: x.anonymous ? 'Anonymous' : x.byName }));
  out.notices = store.notices.slice(-15).reverse().map((n) => ({ id: n.id, title: n.title, at: n.at, by: n.by, read: Object.keys(n.readers).length, unread: community.unread(ctx, n.id).map((p) => p.name) }));
  out.polls = store.polls.slice(-15).reverse().map((p) => ({ id: p.id, question: p.question, closed: p.closed || now > p.closesAt, closesAt: p.closesAt, options: p.options, counts: community.pollCounts(p), kind: p.kind }));
  out.events = store.events.filter((e) => e.at > now - 7 * DAY).sort((a, b) => a.at - b.at).map((e) => ({ id: e.id, title: e.title, at: e.at, going: Object.values(e.rsvp).filter((v) => v === 'going').length, maybe: Object.values(e.rsvp).filter((v) => v === 'maybe').length, no: Object.values(e.rsvp).filter((v) => v === 'no').length }));
  out.handovers = store.handovers.slice(-10).reverse().map((h) => ({ at: h.at, from: h.from, note: h.note, type: h.type }));
  out.noShows = store.noShows.slice(-30).reverse().map((n) => ({ at: n.slotAt, name: n.name, role: shifts.ROLE_NAMES[n.role] || n.role, type: n.type }));
  out.ghosts = store.ghosts.slice(-20).reverse().map((g) => ({ at: g.at, host: g.host, why: g.why, type: g.type }));
  out.rules = store.rules.join('\n');
  out.questions = community.questionsText(ctx);
  out.quizScores = Object.entries(store.answers).map(([id, a]) => ({ discordId: id, right: a.right, wrong: a.wrong })).sort((a, b) => b.right - a.right).slice(0, 10);
  out.replies = store.replies;
  const ratings = store.ratings.filter((r) => r.at > now - 30 * DAY);
  out.ratings = { count: ratings.length, average: ratings.length ? Math.round((ratings.reduce((t, r) => t + r.stars, 0) / ratings.length) * 10) / 10 : null, byStaff: Object.entries(ratings.reduce((m, r) => { const k = r.closedBy || '?'; (m[k] = m[k] || []).push(r.stars); return m; }, {})).map(([who, list]) => ({ who, count: list.length, average: Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 })) };
  out.exits = store.exits.slice(-20).reverse().map((x) => ({ at: x.at, name: x.name, text: x.text }));
  // Who's free for the open spots coming up (smart rota suggestions)
  out.rota = (root.schedule ? root.schedule.upcoming(now) : []).filter((s) => !s.host || !s.cohost || (s.helpers || []).length < (s.helperSpots || 0)).slice(0, 8).map((s) => ({ id: s.id, at: s.at, type: s.type, open: [!s.host && 'Host', !s.cohost && 'Co-host', (s.helpers || []).length < (s.helperSpots || 0) && 'Helper'].filter(Boolean), free: people.suggestForSlot(ctx, s).map((x) => ({ name: x.name, canHost: x.canHost, recent: x.recent, noShows: x.noShows })) }));
  out.digestReady = Boolean(on.modtools && String(root.addons.settings('modtools').digestIds || '').trim());
  void nameOf;
  return out;
}

async function hub(env, body, POST, reply) {
  const { ctx, client, record, account } = env;
  need(env, 'lists', 'ranks', 'host', 'accounts');
  if (!POST) return reply(200, overview(env));
  const op = str(body.op, 30);
  need(env, 'ranks', 'accounts'); // every change is for managers
  const store = C.sp(ctx);
  const done = (message) => reply(200, { ok: true, message });

  if (op === 'suggestion') {
    const x = await mod.setSuggestionStatus(ctx, client, str(body.id, 20), str(body.status, 20), body.reply === undefined ? undefined : str(body.reply, 500));
    record(account.name, 'Suggestion updated', `#${x.n}: ${x.status}`);
    return done(`Suggestion #${x.n} marked ${x.status}.`);
  }
  if (op === 'rules') {
    const list = community.setRules(ctx, str(body.text, 20000));
    record(account.name, 'Rules updated', `${list.length} rules`);
    return done(`Saved ${list.length} rule${list.length === 1 ? '' : 's'}.`);
  }
  if (op === 'questions') {
    const r = community.setQuestions(ctx, str(body.text, 50000));
    record(account.name, 'Knowledge check questions updated', `${r.count}`);
    return done(`Saved ${r.count} question${r.count === 1 ? '' : 's'}.${r.problems.length ? ` Skipped: ${r.problems.slice(0, 3).join(' ')}` : ''}`);
  }
  if (op === 'ask') {
    if (!C.on(ctx, 'knowledge')) throw new UserError('Turn on the Rules and knowledge checks add-on first.');
    const r = await community.askQuestion(ctx, client, Date.now(), true);
    if (!r) throw new UserError('Add some questions and pick a channel in the add-on first.');
    return done(r.posted ? 'Question posted.' : "Couldn't post it. Check the channel.");
  }
  if (op === 'replies') {
    const list = mod.setReplies(ctx, Array.isArray(body.replies) ? body.replies : []);
    record(account.name, 'Saved replies updated', `${list.length}`);
    return done(`Saved ${list.length} repl${list.length === 1 ? 'y' : 'ies'}.`);
  }
  if (op === 'mentor') {
    const menteeId = Number(body.robloxId);
    const r = store.roster[String(menteeId)];
    if (!r) throw new UserError("That person isn't on the staff list.");
    const mentorId = Number(body.mentorId) || 0;
    const mentor = mentorId ? store.roster[String(mentorId)] : null;
    if (mentorId && !mentor) throw new UserError('Pick a mentor from the staff list.');
    if (mentorId === menteeId) throw new UserError("They can't mentor themselves.");
    people.setMentor(ctx, menteeId, r.name, mentor ? { id: mentorId, name: mentor.name } : null);
    if (mentor && body.tell) {
      const d = C.discordOf(C.rootOf(ctx), mentorId);
      await C.dm(client, d, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle("You're a mentor! 🌱").setDescription(`You're now the mentor for **${C.esc(r.name)}**. Could you say hi and help them settle in?`)] });
    }
    record(account.name, 'Mentor set', `${r.name}: ${mentor ? mentor.name : 'none'}`);
    return done(mentor ? `${mentor.name} is now ${r.name}'s mentor.` : `${r.name} has no mentor now.`);
  }
  if (op === 'since') {
    const id = String(Number(body.robloxId));
    if (!store.roster[id]) throw new UserError("That person isn't on the staff list.");
    const at = body.date ? Date.parse(`${str(body.date, 10)}T12:00:00Z`) : null;
    if (body.date && (!at || at > Date.now())) throw new UserError('Pick a date in the past.');
    const p = store.person(id);
    if (at) p.staffSince = at;
    else delete p.staffSince;
    store.save();
    return done('Saved.');
  }
  if (op === 'handover') {
    shifts.addHandover(ctx, { type: str(body.type, 10) === 'training' ? 'training' : 'shift', from: account.name, note: str(body.note, 800) });
    return done('Handover note saved. The next host sees it in their reminder.');
  }
  if (op === 'digest') {
    const n = await mod.sendDigest(ctx, client, Date.now(), true);
    if (!n) throw new UserError("Couldn't send it. Check the Discord user IDs in the Moderation helpers add-on, and that those people allow DMs from server members.");
    return done(`Sent to ${n} ${n === 1 ? 'person' : 'people'}.`);
  }
  if (op === 'roster') {
    const r = await people.updateRoster(ctx, client);
    return done(`Staff list updated. ${r.joined.length} new, ${r.left.length} left.`);
  }
  throw new UserError('Unknown change.');
}

module.exports = { hub, overview };
