'use strict';

/**
 * v51: "Bulk bans" on the Group & ranks page. Bans (or unbans) up to 50 players from the group,
 * the game or both. Each player goes through the same checks, log entry and Undo as a normal ban
 * and gets one Discord message, even when banned from both.
 *
 * Only the owner can use it until the "Bulk bans for staff" add-on is on. Staff then need the
 * Bulk actions tick-box and the matching ban tick-box.
 */

const { UserError } = require('../errors');
const { RobloxError } = require('../roblox');
const { findUser } = require('../robloxActions');
const notice = require('../features/banNotice');

const MAX = 50;
const WHAT = {
  groupban: { label: 'Ban from the group', ban: true, group: true },
  gameban: { label: 'Ban from the game', ban: true, game: true },
  bothban: { label: 'Ban from the group and the game', ban: true, group: true, game: true },
  groupunban: { label: 'Unban from the group', group: true },
  gameunban: { label: 'Unban from the game', game: true },
  bothunban: { label: 'Unban from the group and the game', group: true, game: true },
};
const LENGTHS = { 0: 'permanent', 1: '1 hour', 24: '1 day', 72: '3 days', 168: '1 week', 336: '2 weeks', 720: '30 days' };

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const has = (account, perm) => Boolean(account && Array.isArray(account.perms) && account.perms.includes(perm));
const namesOf = (text) => {
  const seen = new Map();
  for (const n of String(text || '').split(/[\s,;]+/).map((x) => x.replace(/^@/, '')).filter(Boolean)) if (!seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n.slice(0, 40));
  return [...seen.values()];
};

/** Reads and checks what was sent. */
function parse(body) {
  const what = str(body.what, 20);
  const def = Object.prototype.hasOwnProperty.call(WHAT, what) ? WHAT[what] : null;
  if (!def) throw new UserError('Pick what to do.');
  const names = namesOf(body.users);
  if (!names.length) throw new UserError('Type at least one username.');
  if (names.length > MAX) throw new UserError(`Up to ${MAX} players at a time.`);
  // Only a real number counts, so a missing length is never read as 0 (permanent)
  const hours = typeof body.hours === 'number' ? body.hours : NaN;
  if (def.ban && !Object.prototype.hasOwnProperty.call(LENGTHS, String(hours))) throw new UserError('Pick a ban length.');
  const reason = str(body.reason, 300);
  if (def.ban && !reason) throw new UserError('Give a reason. It goes in the log for each player.');
  return { what, def, names, hours: def.ban ? hours : 0, reason, message: def.ban ? str(body.message, 200) : '', tell: body.tell !== false };
}

/** Throws unless this account may do it. approved: a second person said yes, so the add-on isn't checked again. */
function assertAllowed(ctx, account, def, { approved = false } = {}) {
  if (account && account.owner) return;
  const root = ctx.rootCtx || ctx;
  if (!approved && !(root.addons && root.addons.enabled('bulkbans'))) throw new UserError('Only the owner can use Bulk bans.');
  if (!has(account, 'bulk') || (def.group && !has(account, 'groupban')) || (def.game && !has(account, 'gameban'))) throw new UserError("Your dashboard account doesn't have permission to do that. Ask an admin.");
}

const actionOf = (def) => (def.ban ? 'bulkban' : 'bulkunban');

function summaryOf(o) {
  const shown = o.names.slice(0, 6).join(', ');
  return `${o.def.label}${o.def.ban ? ` (${LENGTHS[o.hours]})` : ''}, ${o.names.length} player${o.names.length === 1 ? '' : 's'}: ${shown}${o.names.length > 6 ? ` and ${o.names.length - 6} more` : ''}${o.reason ? ` · Reason: ${o.reason}` : ''}`;
}

/** Does it for one player. Returns { user, ok, text }. */
async function runOne({ ctx, client, runAction, account }, o, input) {
  const parts = [];
  const collect = []; // bans that worked, so the player gets one message about all of them
  let user;
  try {
    user = await findUser(ctx, input);
  } catch (err) {
    return { user: input, ok: false, text: messageOf(err) };
  }
  const step = async (label, body) => {
    try {
      parts.push({ ok: true, text: await runAction(ctx, client, { user: user.name, reason: o.reason, ...body }, account, { collect, keepLonger: true }) });
    } catch (err) {
      parts.push({ ok: false, label, text: messageOf(err) });
    }
  };
  let told = '';
  try {
    if (o.def.group) await step('Group', o.def.ban ? (o.hours ? { action: 'grouptempban', tempHours: o.hours } : { action: 'groupban' }) : { action: 'groupunban' });
    if (o.def.game) await step('Game', o.def.ban ? { action: 'gameban', hours: o.hours, message: o.message } : { action: 'gameunban' });
    if (collect.length && o.tell) told = await notice.tell(ctx, client, { ...Object.assign({}, ...collect), message: o.message });
  } finally {
    notice.release(user.id);
  }
  const both = o.def.group && o.def.game;
  const sameProblem = parts.length === 2 && !parts[0].ok && !parts[1].ok && parts[0].text === parts[1].text;
  const text = (sameProblem ? [parts[0].text] : parts.map((p) => (p.ok || !both ? p.text : `${p.label}: ${p.text}`))).join(' ');
  return { user: `@${user.name}`, input, ok: parts.every((p) => p.ok), text: `${text}${told}` };
}

function messageOf(err) {
  if (!(err instanceof UserError) && !(err instanceof RobloxError)) console.error('[bulk bans]', err);
  return err instanceof UserError || err instanceof RobloxError ? require('../dashboard').plain(err.message).replace(/\\([_*~`|>])/g, '$1') : 'Something went wrong. The details are in the bot window.';
}

/** The whole list in one go: used when a second person approves it. Returns one line for the page. */
async function runAll(env, body) {
  const o = parse(body);
  assertAllowed(env.ctx, env.account, o.def, { approved: Boolean(body.approvedBy) });
  const results = [];
  for (const n of o.names) results.push(await runOne(env, o, n));
  const bad = results.filter((r) => !r.ok);
  return `${o.def.label}: ${results.length - bad.length} of ${results.length} done.${bad.length ? ` Problems: ${bad.map((r) => `${r.user}: ${r.text}`).join('; ')}` : ''}`;
}

module.exports = { WHAT, LENGTHS, MAX, parse, assertAllowed, actionOf, summaryOf, runOne, runAll, namesOf };
