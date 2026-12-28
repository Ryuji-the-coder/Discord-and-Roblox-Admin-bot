'use strict';

/** v42 dashboard routes. Registered in features/routes.js. */

const { UserError } = require('../errors');
const { findUser } = require('../robloxActions');
const ops = require('./ops');
const F = require('./features');
const { bs, newId } = require('./store');

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const can = (env, ...perms) => perms.some((p) => env.can(env.account, p));
const need = (env, ...perms) => {
  if (!can(env, ...perms)) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
};
const owner = (env) => {
  if (!env.account || !env.account.owner) throw new UserError('Only the owner can do this.');
};
const checkPassword = (env, password) => {
  if (!env.users.check(env.account.name, str(password, 200))) throw new UserError("That password isn't right.");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ System page (owner)

async function sysCheckup(env, body, POST, reply) {
  owner(env);
  const { ADDONS } = require('../addons/registry');
  return reply(200, { checks: await ops.checkup(env.ctx, env.client, { addons: ADDONS }) });
}

async function sysSettings(env, body, POST, reply) {
  owner(env);
  if (!POST) return reply(200, { settings: ops.readSettings() });
  checkPassword(env, body.password);
  const changed = ops.saveSettings(body.changes || {});
  env.record(env.account.name, 'Changed settings', changed.join(', '));
  const how = body.restart === true ? ops.restartSoon(1500) : '';
  return reply(200, { ok: true, message: `Saved ${changed.length} setting${changed.length === 1 ? '' : 's'} (${changed.join(', ')}).${body.restart === true ? ` ${how} This page reconnects by itself.` : ' They take effect when the bot restarts.'}` });
}

async function sysLog(env, body, POST, reply) {
  owner(env);
  const only = env.url.searchParams.get('only') === 'all' ? 'all' : 'problems';
  return reply(200, ops.readLog({ only, q: str(env.url.searchParams.get('q'), 60), lines: 300 }));
}

async function sysStorage(env, body, POST, reply) {
  owner(env);
  if (!POST) return reply(200, ops.storage());
  const message = ops.cleanUp(str(body.clean, 20));
  env.record(env.account.name, 'Storage clean-up', message);
  return reply(200, { ok: true, message, storage: ops.storage() });
}

async function sysVersions(env, body, POST, reply) {
  owner(env);
  if (!POST) {
    let version = '';
    try { version = require('../../package.json').version; } catch { version = ''; }
    return reply(200, { version, dashboard: require('../dash/whatsnew').VERSION, copies: ops.codeCopies(), lastUpdate: require('./restart').lastUpdate(), runsBy: require('./restart').supervisor() });
  }
  const op = str(body.op, 20);
  if (op === 'restart') {
    env.record(env.account.name, 'Restarted the bot', '');
    const how = ops.restartSoon(1000);
    return reply(200, { ok: true, message: `${how} This page reconnects by itself.` });
  }
  if (op === 'rollback') {
    checkPassword(env, body.password);
    const name = str(body.name, 60);
    const copy = ops.rollback(name);
    env.record(env.account.name, 'Went back to an older bot version', `${name} (the version before was saved as ${copy})`);
    const how = ops.restartSoon(1500);
    return reply(200, { ok: true, message: `Put the older version back. ${how} This page reconnects by itself.` });
  }
  throw new UserError('Unknown request.');
}

// ------------------------------------------------------------------ Game editors

async function gtQuiz(env, body, POST, reply) {
  need(env, 'quiz', 'accounts');
  const store = bs(env.ctx);
  if (!POST) return reply(200, { quiz: store.d.quiz, quizUniverse: env.ctx.config.quizUniverseId || env.ctx.config.universeId || null });
  if (body.op === 'off') {
    const uni = env.ctx.config.quizUniverseId || env.ctx.config.universeId;
    if (env.ctx.cloud && env.ctx.cloud.configured) await env.ctx.cloud.setDataStoreText(uni, F.GAME_CONFIG, 'quiz', JSON.stringify({ Off: true }));
    store.d.quiz = null;
    store.save();
    env.record(env.account.name, 'Quiz editor', 'Back to the questions in the game');
    return reply(200, { ok: true, message: 'The Quiz Centre uses its own built-in questions and settings again (new servers).' });
  }
  const q = await F.saveQuiz(env.ctx, body, env.account.name);
  env.record(env.account.name, 'Quiz editor', `${q.questions.length} questions (${q.mode}), pass mark ${q.passMark}/${q.perQuiz}`);
  return reply(200, { ok: true, message: `Saved. New Quiz Centre servers use it straight away (${q.questions.length} of your questions, pass mark ${q.passMark} out of ${q.perQuiz}).` });
}

async function gtRankShop(env, body, POST, reply) {
  need(env, 'accounts');
  const store = bs(env.ctx);
  if (!POST) return reply(200, { rankshop: store.d.rankshop });
  const r = await F.saveRankShop(env.ctx, body, env.account.name);
  env.record(env.account.name, 'Rank Shop editor', r.rewards.map((x) => `${x.Rank}=${x.Cost}`).join(', ') || 'back to the script');
  return reply(200, { ok: true, message: r.rewards.length ? `Saved ${r.rewards.length} ranks. The game picks them up within 2 minutes.` : 'Cleared: the game uses the ranks in the PointsAndRanks script again.' });
}

async function gtMenu(env, body, POST, reply) {
  if (!POST) return reply(200, { menu: bs(env.ctx).d.menu });
  need(env, 'accounts', 'announce');
  const m = await F.saveMenu(env.ctx, body, env.account.name);
  env.record(env.account.name, 'Menu', `${m.items.length} items`);
  return reply(200, { ok: true, message: `Saved ${m.items.length} menu item${m.items.length === 1 ? '' : 's'}. Your games pick them up within 2 minutes.` });
}

async function gtPoints(env, body, POST, reply) {
  need(env, 'ranks');
  if (!POST) throw new UserError('Use the form.');
  const user = await findUser(env.ctx, str(body.user, 40));
  const amount = Math.trunc(Number(body.amount));
  await F.adjustPoints(env.ctx, user.id, amount, str(body.reason, 80));
  env.record(env.account.name, amount > 0 ? 'Gave points' : 'Took points', `@${user.name}: ${amount > 0 ? '+' : ''}${amount}${body.reason ? ` (${str(body.reason, 80)})` : ''}`);
  return reply(200, { ok: true, message: `${amount > 0 ? 'Gave' : 'Took'} ${Math.abs(amount)} points ${amount > 0 ? 'to' : 'from'} @${user.name}. They get it next time they're in the game (straight away if they're playing now). Points never go below 0.` });
}

async function gtLeaderboard(env, body, POST, reply) {
  if (!POST) {
    need(env, 'lists');
    const r = await F.readLeaderboard(env.ctx);
    return reply(200, { ...r, past: bs(env.ctx).d.pastSeasons || [] });
  }
  need(env, 'accounts');
  const season = await F.newSeason(env.ctx, body.name, env.account.name);
  env.record(env.account.name, 'New points season', season.name);
  return reply(200, { ok: true, message: `${season.name} has started. The leaderboard counts points earned from now. Points people already have aren't touched.` });
}

async function gtScripts(env, body, POST, reply) {
  need(env, 'lists');
  return reply(200, { games: await F.scriptReport(env.ctx), newest: F.SCRIPT_VERSIONS });
}

// ------------------------------------------------------------------ Staff (HR)

async function hrHandbook(env, body, POST, reply) {
  const store = bs(env.ctx);
  if (!POST) return reply(200, { pages: store.d.handbook, canEdit: can(env, 'accounts') });
  need(env, 'accounts');
  const op = str(body.op, 10);
  if (op === 'remove') {
    store.d.handbook = store.d.handbook.filter((p) => p.id !== str(body.id, 20));
  } else if (op === 'move') {
    const i = store.d.handbook.findIndex((p) => p.id === str(body.id, 20));
    const j = i + (body.dir === 'up' ? -1 : 1);
    if (i >= 0 && j >= 0 && j < store.d.handbook.length) [store.d.handbook[i], store.d.handbook[j]] = [store.d.handbook[j], store.d.handbook[i]];
  } else {
    const title = str(body.title, 80);
    const text = str(body.body, 20_000);
    if (!title || !text) throw new UserError('Give the page a title and some text.');
    const existing = store.d.handbook.find((p) => p.id === str(body.id, 20));
    if (existing) Object.assign(existing, { title, body: text, updated: Date.now(), by: env.account.name });
    else {
      if (store.d.handbook.length >= 60) throw new UserError('Up to 60 pages.');
      store.d.handbook.push({ id: newId(), title, body: text, updated: Date.now(), by: env.account.name });
    }
  }
  store.save();
  env.record(env.account.name, 'Staff handbook', op === 'remove' ? 'Removed a page' : str(body.title, 80) || 'Reordered');
  return reply(200, { ok: true, pages: store.d.handbook, message: 'Saved.' });
}

const KINDS = { praise: 'Praise', tip: 'Tip to improve', concern: 'Concern' };
async function hrFeedback(env, body, POST, reply) {
  const store = bs(env.ctx);
  const admin = can(env, 'accounts');
  if (!POST) {
    const list = admin ? store.d.feedback : store.d.feedback.filter((f) => f.from === env.account.name);
    return reply(200, { feedback: list.slice(-300).reverse(), admin, kinds: KINDS });
  }
  if (body.op === 'remove') {
    need(env, 'accounts');
    store.d.feedback = store.d.feedback.filter((f) => f.id !== str(body.id, 20));
    store.save();
    return reply(200, { ok: true, message: 'Removed.' });
  }
  const about = str(body.about, 40);
  const text = str(body.text, 1500);
  if (!about || !text) throw new UserError('Say who it\'s about and what you want to say.');
  if (about.toLowerCase() === env.account.name.toLowerCase()) throw new UserError("You can't give feedback about yourself.");
  const kind = KINDS[body.kind] ? body.kind : 'praise';
  store.d.feedback.push({ id: newId(), about, from: env.account.name, kind, text, at: Date.now() });
  store.d.feedback = store.d.feedback.slice(-2000);
  store.save();
  env.record(env.account.name, 'Gave staff feedback', `${KINDS[kind]} about ${about}`);
  return reply(200, { ok: true, message: 'Thanks! Your feedback was sent to the admins. The person it\'s about doesn\'t see who sent it.' });
}

async function hrDemotions(env, body, POST, reply) {
  need(env, 'ranks');
  const days = Math.min(365, Math.max(7, Number(env.url.searchParams.get('days')) || 30));
  return reply(200, { days, people: await F.demotionSuggestions(env.ctx, { days }) });
}

// ------------------------------------------------------------------ Moderation

async function modTemplates(env, body, POST, reply) {
  const store = bs(env.ctx);
  if (!POST) return reply(200, { templates: store.d.templates });
  need(env, 'gameban', 'groupban', 'strikes');
  if (body.op === 'remove') store.d.templates = store.d.templates.filter((t) => t.id !== str(body.id, 20));
  else {
    const name = str(body.name, 40);
    const reason = str(body.reason, 300);
    if (!name || !reason) throw new UserError('Give the template a name and a reason.');
    if (store.d.templates.length >= 40) throw new UserError('Up to 40 templates.');
    const hours = [1, 24, 72, 168, 720, 0].includes(Number(body.hours)) ? Number(body.hours) : 168;
    store.d.templates.push({ id: newId(), name, reason, hours, message: str(body.message, 200) });
  }
  store.save();
  return reply(200, { ok: true, templates: store.d.templates, message: 'Saved.' });
}

async function modEvidence(env, body, POST, reply) {
  need(env, 'lists', 'strikes', 'gameban');
  if (!POST) {
    const id = str(env.url.searchParams.get('user'), 20);
    if (!/^\d+$/.test(id)) throw new UserError('Pick a player.');
    return reply(200, { evidence: F.evidenceList(env.ctx, id) });
  }
  need(env, 'strikes', 'gameban', 'groupban');
  F.removeEvidence(env.ctx, str(String(body.user), 20), str(body.id, 20));
  env.record(env.account.name, 'Removed evidence', `Player ${str(String(body.user), 20)}`);
  return reply(200, { ok: true, message: 'Picture removed.' });
}

async function modOffenders(env, body, POST, reply) {
  need(env, 'lists');
  return reply(200, { people: F.repeatOffenders(env.ctx, { min: Number(env.url.searchParams.get('min')) || 3 }), ending: await F.bansEndingSoon(env.ctx, { within: 3 * 86_400_000 }).catch(() => []) });
}

const MASS = { gamekick: 'Kick from the game', gameban: 'Ban from the game', gameunban: 'Unban from the game', groupkick: 'Kick from the group', groupban: 'Ban from the group', groupunban: 'Unban from the group', quizblacklist: 'Quiz blacklist' };
async function modMass(env, body, POST, reply) {
  owner(env);
  if (!POST) return reply(200, { actions: MASS });
  const action = str(body.action, 20);
  if (!MASS[action]) throw new UserError('Pick an action.');
  const reason = str(body.reason, 300);
  if (!reason) throw new UserError('Give a reason. It goes in the log for each player.');
  const names = [...new Set(String(body.users || '').split(/[\s,;]+/).map((x) => x.trim().replace(/^@/, '')).filter(Boolean))];
  if (!names.length) throw new UserError('Paste some usernames or user IDs.');
  if (names.length > 50) throw new UserError('Up to 50 at a time.');
  checkPassword(env, body.password);
  const results = [];
  for (const user of names) {
    try {
      const msg = await env.runAction(env.ctx, env.client, { action, user, reason, hours: Number(body.hours) || 0, message: str(body.message, 200) }, env.account, { keepLonger: true }); // v52.2: never shortens a longer ban
      results.push({ user, ok: true, text: msg });
    } catch (err) {
      results.push({ user, ok: false, text: err.message });
    }
    await sleep(400);
  }
  const done = results.filter((r) => r.ok).length;
  env.record(env.account.name, 'Mass action', `${MASS[action]}: ${done} of ${names.length} done`);
  return reply(200, { ok: true, results, message: `${MASS[action]}: ${done} of ${names.length} done.` });
}

/**
 * v51: Bulk bans. Does a couple of players per request and returns the names still to do, so the page
 * can show progress and a long list never times out on a phone.
 */
async function modBulkBan(env, body, POST, reply) {
  const B = require('./bulkBan');
  const { ctx, account } = env;
  if (!POST) {
    const list = Object.entries(B.WHAT).filter(([, def]) => { try { B.assertAllowed(ctx, account, def); return true; } catch { return false; } });
    return reply(200, { what: Object.fromEntries(list.map(([k, d]) => [k, { label: d.label, ban: Boolean(d.ban), group: Boolean(d.group), game: Boolean(d.game) }])), lengths: B.LENGTHS, max: B.MAX, tells: ctx.addons.enabled('banmessages'), showsReason: ctx.addons.settings('banmessages').showReason === true && ctx.addons.settings('banmessages').group === true });
  }
  const o = B.parse(body);
  B.assertAllowed(ctx, account, o.def);
  const action = B.actionOf(o.def);
  const S = require('../plus/safety');
  if (S.needsSecond(ctx, account, { action })) {
    const summary = B.summaryOf(o);
    S.requestApproval(ctx, account, { action, what: o.what, users: o.names.join('\n'), hours: o.hours, reason: o.reason, message: o.message, tell: o.tell }, summary, 'bulk');
    env.record(account.name, 'Asked for approval', summary);
    return reply(200, { ok: true, waiting: true, results: [], left: [], message: "This needs a second person to approve it. It's waiting on the Approvals page (it runs out in 24 hours)." });
  }
  const now = o.names.slice(0, 2);
  const results = [];
  for (const n of now) {
    const r = await B.runOne(env, o, n);
    results.push({ user: r.user, input: n, ok: r.ok, text: r.text });
    env.record(account.name, o.def.ban ? 'Bulk ban' : 'Bulk unban', `${o.def.label}: ${r.user}: ${r.text}${o.reason ? ` · Reason: ${o.reason}` : ''}`, r.ok);
  }
  return reply(200, { ok: true, results, left: o.names.slice(now.length) });
}

async function modWordFilter(env, body, POST, reply) {
  need(env, 'accounts', 'discordtools');
  const store = bs(env.ctx);
  if (!POST) return reply(200, store.d.wordfilter);
  const message = await F.syncWordFilter(env.ctx, env.client, { words: body.words, alertChannelId: /^\d{15,25}$/.test(str(body.alertChannelId, 25)) ? str(body.alertChannelId, 25) : '', timeoutSeconds: [0, 60, 300, 600, 3600].includes(Number(body.timeoutSeconds)) ? Number(body.timeoutSeconds) : 0 });
  env.record(env.account.name, 'Word filter', message);
  return reply(200, { ok: true, message });
}

// ------------------------------------------------------------------ Embed builder

async function embed(env, body, POST, reply) {
  need(env, 'announce');
  if (!POST) throw new UserError('Use the form.');
  const e = F.buildEmbed(body);
  if (body.preview) return reply(200, { embed: e });
  const channelId = str(body.channelId, 25);
  if (!/^\d{15,25}$/.test(channelId)) throw new UserError('Pick a channel.');
  const guild = env.client && env.client.guilds ? env.client.guilds.cache.get(String(env.sctx.config.serverId)) : null;
  const ch = guild ? guild.channels.cache.get(channelId) : null;
  if (!ch || typeof ch.send !== 'function') throw new UserError("That channel isn't in your Discord server.");
  const content = str(body.content, 1000);
  await ch.send({ content: content || undefined, embeds: [e], allowedMentions: { parse: body.ping ? ['roles', 'everyone'] : [] } }).catch((err) => {
    throw new UserError(`Discord didn't accept it: ${err.message}`);
  });
  env.record(env.account.name, 'Posted an embed', `#${ch.name}: ${e.title || (e.description || '').slice(0, 60)}`);
  return reply(200, { ok: true, message: `Posted in #${ch.name}.` });
}

// ------------------------------------------------------------------ Cafe

async function cafeStats(env, body, POST, reply) {
  need(env, 'lists');
  const days = Math.min(30, Math.max(1, Number(env.url.searchParams.get('days')) || 7));
  const stats = await F.cafeStats(env.ctx, days).catch((err) => ({ days: [], on: false, error: err.message }));
  return reply(200, {
    on: stats.on,
    error: stats.error || null,
    summary: F.cafeSummary(stats),
    days: stats.days,
    players: F.playerChart(env.ctx, days),
    playerHistory: env.ctx.addons.enabled('playerhistory'),
    goals: await F.goalsWithProgress(env.ctx).catch(() => []),
    report: env.ctx.addons.enabled('dailyreport'),
  });
}

async function cafeMistakes(env, body, POST, reply) {
  const store = bs(env.ctx);
  if (!POST) {
    need(env, 'lists', 'host');
    const since = Date.now() - 30 * 86_400_000;
    const recent = store.d.mistakes.filter((m) => m.at >= since);
    const byStaff = {};
    for (const m of recent) byStaff[m.staff] = (byStaff[m.staff] || 0) + 1;
    return reply(200, { mistakes: store.d.mistakes.slice(-200).reverse(), byStaff: Object.entries(byStaff).sort((a, b) => b[1] - a[1]).map(([staff, count]) => ({ staff, count })) });
  }
  need(env, 'host', 'strikes');
  if (body.op === 'remove') store.d.mistakes = store.d.mistakes.filter((m) => m.id !== str(body.id, 20));
  else {
    const staff = str(body.staff, 40).replace(/^@/, '');
    const what = str(body.what, 300);
    if (!staff || !what) throw new UserError('Say who and what went wrong.');
    const kinds = ['wrong item', 'missed item', 'slow', 'rude', 'other'];
    store.d.mistakes.push({ id: newId(), staff, what, kind: kinds.includes(body.kind) ? body.kind : 'other', at: Date.now(), by: env.account.name });
    store.d.mistakes = store.d.mistakes.slice(-3000);
  }
  store.save();
  return reply(200, { ok: true, message: 'Saved.' });
}

async function cafeGoals(env, body, POST, reply) {
  const store = bs(env.ctx);
  if (!POST) return reply(200, { goals: await F.goalsWithProgress(env.ctx), metrics: F.METRICS });
  need(env, 'accounts');
  if (body.op === 'remove') store.d.goals = store.d.goals.filter((g) => g.id !== str(body.id, 20));
  else {
    const name = str(body.name, 60);
    const target = Math.floor(Number(body.target));
    if (!name) throw new UserError('Give the goal a name.');
    if (!F.METRICS[body.metric]) throw new UserError('Pick what to count.');
    if (!(target > 0 && target <= 10_000_000)) throw new UserError('Pick a target number.');
    if (store.d.goals.length >= 12) throw new UserError('Up to 12 goals.');
    store.d.goals.push({ id: newId(), name, metric: body.metric, target, period: body.period === 'week' ? 'week' : 'month', made: Date.now(), by: env.account.name });
  }
  store.save();
  return reply(200, { ok: true, message: 'Saved.', goals: await F.goalsWithProgress(env.ctx) });
}

async function cafeReport(env, body, POST, reply) {
  need(env, 'accounts');
  if (!env.ctx.addons.enabled('dailyreport')) throw new UserError('Turn on "Daily cafe report" in Add-ons first.');
  const store = bs(env.ctx);
  store.d.report.lastDay = '';
  store.save();
  const lines = await F.dailyReport(env.ctx, env.client, Date.now() + (env.ctx.addons.settings('dailyreport').time ? 0 : 0));
  return reply(200, { ok: true, message: lines ? 'Posted yesterday\'s report.' : 'Not posted yet: it posts after the time set in the add-on, once Roblox is answering.' });
}

module.exports = {
  '/api/sys/checkup': sysCheckup,
  '/api/sys/settings': sysSettings,
  '/api/sys/log': sysLog,
  '/api/sys/storage': sysStorage,
  '/api/sys/versions': sysVersions,
  '/api/gt/quiz': gtQuiz,
  '/api/gt/rankshop': gtRankShop,
  '/api/gt/menu': gtMenu,
  '/api/gt/points': gtPoints,
  '/api/gt/leaderboard': gtLeaderboard,
  '/api/gt/scripts': gtScripts,
  '/api/hr/handbook': hrHandbook,
  '/api/hr/feedback': hrFeedback,
  '/api/hr/demotions': hrDemotions,
  '/api/mod/templates': modTemplates,
  '/api/mod/evidence': modEvidence,
  '/api/mod/offenders': modOffenders,
  '/api/mod/mass': modMass,
  '/api/mod/bulkban': modBulkBan,
  '/api/mod/wordfilter': modWordFilter,
  '/api/embed': embed,
  '/api/cafe/stats': cafeStats,
  '/api/cafe/mistakes': cafeMistakes,
  '/api/cafe/goals': cafeGoals,
  '/api/cafe/report': cafeReport,
};
