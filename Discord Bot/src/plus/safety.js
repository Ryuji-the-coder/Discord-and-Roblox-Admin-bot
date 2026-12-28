'use strict';

/** v35 safety: case numbers, two-person approval, re-verify after a ban, computer health. */

const fs = require('node:fs');
const os = require('node:os');
const C = require('../staffplus/common');
const { UserError } = require('../errors');
const { ps, newId } = require('./store');

const { esc, DAY } = C;

// ---------------------------------------------------------------- case numbers

const CASE_WORTHY = /\b(banned|unbanned|ban lifted|ban ended|kicked|strike given|strikes cleared|warned|warnings cleared|timed out|blacklisted|ban appeal)\b/i;
let caseRoot = null;

/** Called by util.buildLogEmbed for every log entry. Returns a case number, or null. */
function caseFor({ action, target, by, reason, details }) {
  if (!caseRoot || !caseRoot.addons || !caseRoot.addons.enabled('cases')) return null;
  if (!CASE_WORTHY.test(String(action || ''))) return null;
  const store = ps(caseRoot);
  store.cases.seq += 1;
  const n = store.cases.seq;
  store.cases.items.push({ n, at: Date.now(), action: String(action).slice(0, 80), target: String(target || '').slice(0, 200), by: String(by || '').slice(0, 120), reason: String(reason || '').slice(0, 300), details: String(details || '').slice(0, 300) });
  store.save();
  return n;
}
function installCases(root) {
  caseRoot = root;
  require('../util').setCaseHook(caseFor);
}
function getCase(ctx, n) {
  return ps(ctx).cases.items.find((c) => c.n === Number(n)) || null;
}
function findCases(ctx, text, limit = 15) {
  const q = String(text || '').toLowerCase().replace(/^@/, '').trim();
  if (!q) return [];
  return ps(ctx).cases.items.filter((c) => c.target.toLowerCase().includes(q)).slice(-limit).reverse();
}
function caseEmbed(c) {
  return new C.EmbedBuilder()
    .setColor(/unban|lifted|cleared|ended|accepted/i.test(c.action) ? C.COLORS.ok : C.COLORS.warn)
    .setTitle(`Case #${c.n}: ${c.action}`)
    .addFields(
      { name: 'Who', value: esc(c.target) || '-', inline: true },
      { name: 'By', value: esc(c.by) || '-', inline: true },
      { name: 'When', value: `<t:${Math.floor(c.at / 1000)}:f>`, inline: true },
      ...(c.reason ? [{ name: 'Reason', value: esc(c.reason).slice(0, 1024) }] : []),
      ...(c.details ? [{ name: 'Details', value: esc(c.details).slice(0, 1024) }] : []),
    );
}

// ---------------------------------------------------------------- two-person approval

const RISKY = {
  bans: { label: 'Group and game bans', actions: ['groupban', 'grouptempban', 'gameban', 'bulkban'] },
  bulk: { label: 'Bulk actions', actions: ['bulkrank', 'acceptalljoin', 'declinealljoin', 'bulkban', 'bulkunban'] },
  shutdown: { label: 'Restarting all game servers', actions: ['gameshutdown'] },
  kicks: { label: 'Group kicks', actions: ['groupkick'] },
};

/** Does this dashboard action need a second person? */
function needsSecond(ctx, account, body, rankOf = null) {
  if (!ctx.addons || !ctx.addons.enabled('twoperson')) return false;
  if (body && body.approvedBy) return false;
  const s = ctx.addons.settings('twoperson');
  if (account && account.owner && !s.ownerToo) return false;
  const action = String((body && body.action) || '');
  for (const [key, r] of Object.entries(RISKY)) if (s[key] && r.actions.includes(action)) return true;
  if (action === 'setrank' && Number(s.minRank) > 0 && rankOf !== null && rankOf >= Number(s.minRank)) return true;
  return false;
}

function requestApproval(ctx, account, body, summary, perm) {
  const store = ps(ctx);
  const open = store.approvals.filter((a) => a.status === 'waiting');
  if (open.length >= 50) throw new UserError('There are already 50 actions waiting for approval. Approve or cancel some first.');
  const item = { id: newId(), at: Date.now(), by: account.name, body: { ...body }, summary: String(summary).slice(0, 200), perm, status: 'waiting' };
  delete item.body.approvedBy;
  store.approvals.push(item);
  store.save();
  require('../features').notifyStaff(C.rootOf(ctx), 'approvals', { title: 'Needs your approval', body: `${account.name}: ${item.summary}`, url: '/#approvals' });
  return item;
}

/** v52: call at start. An approval the bot was in the middle of when it stopped goes back on the list, instead of vanishing. */
function recoverApprovals(ctx) {
  const store = ps(ctx);
  const stuck = store.approvals.filter((a) => a.status === 'running');
  for (const a of stuck) a.status = 'waiting';
  if (stuck.length) store.save();
  return stuck.length;
}

function expireApprovals(ctx, now = Date.now()) {
  const store = ps(ctx);
  let n = 0;
  for (const a of store.approvals) if (a.status === 'waiting' && now - a.at > DAY) { a.status = 'expired'; n += 1; }
  if (n) store.save();
  return n;
}

// ---------------------------------------------------------------- re-verify after a ban

/** Remembers every Roblox account a Discord user has linked. Wraps links.set once. */
function installLinkHistory(root) {
  const links = root.links;
  if (!links || links.__history) return;
  links.__history = true;
  const set = links.set.bind(links);
  links.set = (discordId, value, ...rest) => {
    try {
      const store = ps(root);
      const list = store.linkHistory[String(discordId)] || (store.linkHistory[String(discordId)] = []);
      if (value && value.robloxId && !list.some((x) => Number(x.robloxId) === Number(value.robloxId))) {
        list.push({ robloxId: Number(value.robloxId), name: String(value.name || ''), at: Date.now() });
        if (list.length > 20) list.splice(0, list.length - 20);
        store.save();
      }
    } catch {
      // never stop a link because of this
    }
    return set(discordId, value, ...rest);
  };
}

/**
 * Called by /verify before linking. If this Discord user's earlier Roblox account is banned,
 * tells staff (and stops it, if the setting says so).
 */
async function checkReverify(ctx, client, discordId, newRoblox) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('altcheck')) return null;
  const s = root.addons.settings('altcheck');
  if (!s.reverify) return null;
  const earlier = (ps(root).linkHistory[String(discordId)] || []).filter((x) => Number(x.robloxId) !== Number(newRoblox.id));
  const current = root.links.get(String(discordId));
  if (current && Number(current.robloxId) !== Number(newRoblox.id) && !earlier.some((x) => Number(x.robloxId) === Number(current.robloxId))) earlier.push({ robloxId: Number(current.robloxId), name: current.name });
  const hits = [];
  for (const old of earlier.slice(-5)) {
    const group = await root.roblox.getBan(old.robloxId).catch(() => null);
    if (group) hits.push(`@${old.name} is banned from the group`);
    if (root.cloud && root.cloud.configured && root.cloud.getRestriction) {
      const game = await root.cloud.getRestriction(old.robloxId).catch(() => null);
      if (game && game.banned) hits.push(`@${old.name} is banned from the game`);
    }
  }
  if (!hits.length) return null;
  const channelId = s.channelId || root.config.logChannelId;
  await C.post(client, channelId, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.danger).setTitle('⚠️ Possible alt account')
      .setDescription(`<@${discordId}> is linking **@${esc(newRoblox.name)}**, but an account they linked before is banned:\n${hits.map((h) => `• ${esc(h)}`).join('\n')}${s.blockReverify ? '\n\nThe link was **stopped**.' : '\n\nThe link went ahead. Check whether this is a ban dodge.'}`).setTimestamp()],
  });
  if (s.blockReverify) throw new UserError("You can't link a new Roblox account while your earlier one is banned. Ask a staff member if you think this is a mistake.");
  return hits;
}

// ---------------------------------------------------------------- computer health

function recordStart(root, now = Date.now()) {
  const store = ps(root);
  store.starts.push(now);
  store.save();
  const recent = store.starts.filter((t) => now - t < 10 * 60_000).length;
  return recent;
}

function diskFree(dir) {
  try {
    const s = fs.statfsSync(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

/** Checks disk space, restarts, and whether off-site backups work. Alerts once per problem. */
async function checkComputer(ctx, client, { now = Date.now(), disk = null, startsNow = null } = {}) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('computerhealth')) return [];
  const s = root.addons.settings('computerhealth');
  const store = ps(root);
  const problems = [];
  const d = disk || diskFree(os.homedir());
  if (d && Number(s.diskGb) > 0 && d.free < Number(s.diskGb) * 1024 ** 3) problems.push({ key: 'disk', text: `Only **${(d.free / 1024 ** 3).toFixed(1)} GB** of disk space left on the Mac Mini. When it runs out, the bot can't save anything. Empty the Bin and delete big files you don't need.` });
  const starts = startsNow !== null ? startsNow : store.starts.filter((t) => now - t < 10 * 60_000).length;
  if (starts >= 3) problems.push({ key: 'restarts', text: `The bot has restarted **${starts} times in 10 minutes**, so something keeps crashing it. Double-click **Show bot messages.command** to see the error.` });
  const backups = root.addonState ? root.addonState.get('backupCopy', null) : null;
  if (backups && backups.ok === false && now - backups.at < 2 * DAY) problems.push({ key: 'backup', text: `Copying the backup to ${esc(backups.where)} failed: ${esc(backups.error)}` });
  const sent = [];
  for (const p of problems) {
    const key = `computer:${p.key}`;
    if (now - (store.done[key] || 0) < 12 * 60 * 60_000) continue; // at most twice a day per problem
    store.done[key] = now;
    sent.push(p.key);
    const e = new C.EmbedBuilder().setColor(C.COLORS.danger).setTitle('🖥️ The Mac Mini needs attention').setDescription(p.text).setTimestamp(now);
    await C.post(client, root.config.logChannelId, { embeds: [e] });
    if (typeof root.ownerDiscordId === 'function') await C.dm(client, root.ownerDiscordId(), { embeds: [e] });
  }
  if (sent.length) store.save();
  return sent;
}

module.exports = { caseFor, installCases, getCase, findCases, caseEmbed, CASE_WORTHY, RISKY, needsSecond, requestApproval, expireApprovals, recoverApprovals, installLinkHistory, checkReverify, recordStart, checkComputer, diskFree };
