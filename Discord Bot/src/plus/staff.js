'use strict';

/** v35 staff: weekly inactive staff check, promotion suggestions, shift swap approval. */

const C = require('../staffplus/common');
const { UserError } = require('../errors');
const { ps, newId } = require('./store');

const { esc, DAY } = C;

/** Is it the chosen day and time (UK) this week, and not done yet? */
function dueWeekly(root, key, s, now) {
  const t = C.londonParts(now);
  if (String(t.dow) !== String(s.day)) return false;
  if (t.time < (s.time || '18:00')) return false;
  return ps(root).once(`${key}:${t.date}`);
}

function staffList(root) {
  return Object.entries(C.sp(root).roster).filter(([, r]) => !r.left).map(([k, r]) => ({ id: Number(k), name: r.name, rank: r.rank, roleName: r.roleName }));
}

/** Notes when staff chat in Discord (for the inactive check). */
function noteChat(root, message) {
  if (!root.addons.enabled('inactivecheck') || !message.author || message.author.bot) return;
  const store = ps(root);
  const prev = store.seen[message.author.id] || 0;
  store.seen[message.author.id] = Date.now();
  if (Date.now() - prev > 60 * 60_000) store.save(); // save at most hourly per person
}

/** Staff with nothing in the last N days: no shifts, no orders, no Discord messages, not on leave. */
async function findInactive(ctx, now = Date.now()) {
  const root = C.rootOf(ctx);
  const s = root.addons.settings('inactivecheck');
  const days = Number(s.days) || 14;
  const since = now - days * DAY;
  const { sessionsFor } = require('../staffplus/people');
  const orders = await require('../more/live').ordersByDay(root, 14, now).catch(() => null);
  // v52.2: "can't read the orders" isn't "they did nothing": don't tell active staff they've been missed
  if (orders && orders.failed) throw new UserError("Roblox isn't answering, so staff orders can't be checked. Try again in a few minutes.");
  const ordered = new Set(((orders && (orders.everyone || orders.staff)) || []).filter((x) => x.orders > 0).map((x) => Number(x.id)));
  const out = [];
  for (const p of staffList(root)) {
    if (Number(s.minRank) > 0 && Number(p.rank) < Number(s.minRank)) continue;
    if (root.loa && root.loa.activeFor(p.id, since, now)) continue;
    const sessions = sessionsFor(root, p.id, since).length;
    const discordId = C.discordOf(root, p.id);
    const chatted = discordId && (ps(root).seen[discordId] || 0) >= since;
    if (sessions || chatted || ordered.has(p.id)) continue; // orders: the last 14 days, from the CafeExtras game script
    out.push({ ...p, discordId, lastChat: discordId ? ps(root).seen[discordId] || null : null });
  }
  return { days, people: out };
}

async function inactiveReport(ctx, client, now = Date.now(), force = false) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('inactivecheck')) return null;
  const s = root.addons.settings('inactivecheck');
  if (!force && !dueWeekly(root, 'inactive', s, now)) return null;
  let r;
  try {
    r = await findInactive(root, now);
  } catch (err) {
    if (force) throw err;
    delete ps(root).done[`inactive:${C.londonParts(now).date}`]; // try again in 5 minutes
    ps(root).save();
    return null;
  }
  const lines = r.people.slice(0, 40).map((p) => `• **${esc(p.name)}**${p.roleName ? ` (${esc(p.roleName)})` : ''}${p.discordId ? ` <@${p.discordId}>` : ''}`);
  const text = r.people.length ? `No shifts, orders or Discord messages in the last **${r.days} days** (staff on leave are left out):\n\n${lines.join('\n')}${r.people.length > 40 ? `\n…and ${r.people.length - 40} more` : ''}` : `Everyone has been active in the last ${r.days} days. 🎉`;
  const channelId = s.channelId || (root.addons.settings('staffcare').managerChannelId) || root.config.logChannelId;
  await C.post(client, channelId, { embeds: [new C.EmbedBuilder().setColor(r.people.length ? C.COLORS.warn : C.COLORS.ok).setTitle(`😴 Inactive staff: ${r.people.length}`).setDescription(text.slice(0, 4000)).setTimestamp(now)] }, { keep: 720 });
  if (s.dmThem) {
    for (const p of r.people) if (p.discordId) await C.dm(client, p.discordId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('👋 We miss you!').setDescription(`We haven't seen you at the cafe for a while. If you need a break, ask for leave with \`/loa\`. Otherwise, we'd love to see you at a shift soon!`)] });
  }
  return r;
}

/** Staff who meet everything on their next-rank checklist. Makes a promotion request for each. */
async function promotionSuggestions(ctx, client, now = Date.now(), force = false) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('promosuggest')) return null;
  const s = root.addons.settings('promosuggest');
  if (!force && !dueWeekly(root, 'promosuggest', s, now)) return null;
  const { nextRankChecklist } = require('../staffplus/people');
  const roles = await root.roblox.getRoles().catch(() => []);
  const made = [];
  for (const p of staffList(root)) {
    if (root.promotions && root.promotions.pending().some((x) => Number(x.robloxId) === p.id)) continue;
    const c = await nextRankChecklist(root, p.id, now).catch(() => null);
    if (!c || !c.ready || !c.next) continue;
    const role = roles.find((r) => r.rank === c.next.rank);
    if (!role) continue;
    try {
      const item = root.promotions.add({ robloxId: p.id, name: p.name, fromRank: c.current.rank, fromRankName: c.current.name, toRank: c.next.rank, toRankName: c.next.name, toRoleId: role.id, reason: `Meets everything on the ${c.next.name} checklist: ${c.items.map((i) => `${i.label} (${i.have})`).join('; ')}`, by: 'Automatic' });
      made.push(item);
    } catch {
      // already waiting
    }
  }
  if (made.length) {
    const channelId = s.channelId || (root.addons.settings('staffcare').managerChannelId) || root.config.logChannelId;
    await C.post(client, channelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle(`⬆️ Ready for promotion: ${made.length}`).setDescription(`${made.map((m) => `• **${esc(m.name)}**: ${esc(m.fromRankName)} → **${esc(m.toRankName)}**`).join('\n')}\n\nThey meet everything on their next-rank checklist. Each one is waiting as a promotion request for a manager to approve or deny.`.slice(0, 4000)).setTimestamp(now)] }, { keep: 720 });
    require('../features').notifyStaff(root, 'promotions', { title: 'Ready for promotion', body: made.map((m) => m.name).join(', '), url: '/#promotions' });
  }
  return made;
}

// ---------------------------------------------------------------- shift swap approval

function swapNeedsApproval(root) {
  return root.addons.enabled('shifttools') && Boolean(root.addons.settings('shifttools').swapApproval);
}

/** Saves a swap waiting for a manager and posts Approve / Deny. */
async function askSwapApproval(ctx, client, { slotId, role, fromId, taker, takerDiscord }) {
  const root = C.rootOf(ctx);
  const slot = root.schedule && root.schedule.get(slotId);
  if (!slot) throw new UserError('That slot has already happened or been cancelled.');
  const store = ps(root);
  if (store.swaps.some((x) => x.status === 'waiting' && x.slotId === slotId && x.role === role && String(x.fromId) === String(fromId))) throw new UserError('Someone has already asked to take this spot. A manager will decide.');
  const item = { id: newId(), at: Date.now(), slotId, role, fromId, taker, takerDiscord, status: 'waiting' };
  store.swaps.push(item);
  store.save();
  const unix = Math.floor(slot.at / 1000);
  const channelId = (root.addons.settings('staffcare').managerChannelId) || root.config.logChannelId;
  await C.post(client, channelId, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('🔁 Shift swap needs approval').setDescription(`**${esc(taker.name)}** wants to take the **${role}** spot on <t:${unix}:F> from someone who can't make it.`)],
    components: [C.row(C.btn(`ao|swaps|ok|${item.id}`, 'Approve', C.ButtonStyle.Success), C.btn(`ao|swaps|no|${item.id}`, 'Deny', C.ButtonStyle.Danger))],
  });
  return item;
}

function getSwap(root, id) {
  return ps(root).swaps.find((x) => x.id === id) || null;
}

module.exports = { findInactive, inactiveReport, promotionSuggestions, noteChat, swapNeedsApproval, askSwapApproval, getSwap, dueWeekly };
