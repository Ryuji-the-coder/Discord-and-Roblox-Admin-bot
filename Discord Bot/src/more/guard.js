'use strict';

/** Panic button, temporary ranks and roles, role panels and the group wall guard. */

const { UserError, findMember } = require('../errors');
const C = require('../staffplus/common');
const { ms, newId } = require('./store');

const { esc, DAY } = C;

// ---------------------------------------------------------------- panic button

const isPanic = (ctx) => Boolean(ms(ctx).panic && ms(ctx).panic.on);

/** Wraps the Roblox client so ranks, bans, removals and join requests are refused while the panic button is on. */
function installPanicGuard(ctx) {
  const root = C.rootOf(ctx);
  const r = root.roblox;
  if (!r || r.__panicGuard) return;
  r.__panicGuard = true;
  for (const name of ['setRole', 'exile', 'ban', 'unban', 'acceptJoinRequest', 'declineJoinRequest', 'setShout']) {
    const real = r[name];
    if (typeof real !== 'function') continue;
    r[name] = function guarded(...args) {
      if (isPanic(root)) throw new UserError('The panic button is on: ranks, bans and removals are paused. The owner can turn it off with /panic off.');
      return real.apply(this, args);
    };
  }
}

async function setPanic(ctx, client, on, { by, reason = '' } = {}) {
  const store = ms(ctx);
  store.panic = on ? { on: true, at: Date.now(), by: String(by || ''), reason: String(reason || '').slice(0, 200) } : { on: false, at: Date.now(), by: String(by || '') };
  store.save();
  const root = C.rootOf(ctx);
  const text = on
    ? `🚨 **Panic button pressed** by ${esc(by)}.${reason ? `\n> ${esc(reason)}` : ''}\n\nEvery staff login except the owner's is logged out and locked. Ranks, bans, removals, join requests and moderation commands are paused until it's turned off.`
    : `✅ **Panic button turned off** by ${esc(by)}. Everything works normally again.`;
  await C.post(client, root.config.logChannelId, { embeds: [new C.EmbedBuilder().setColor(on ? C.COLORS.danger : C.COLORS.ok).setDescription(text).setTimestamp()] });
  if (typeof root.ownerDiscordId === 'function') await C.dm(client, root.ownerDiscordId(), { embeds: [new C.EmbedBuilder().setColor(on ? C.COLORS.danger : C.COLORS.ok).setDescription(text)] });
  if (root.onPanic) root.onPanic(on); // the dashboard logs everyone else out
  return store.panic;
}

// ---------------------------------------------------------------- temporary ranks

/** "7d", "12h", "2w", "30m" */
function parseLength(text, max = 365 * DAY) {
  const s = String(text || '').toLowerCase().replace(/\s+/g, '');
  const parts = [...s.matchAll(/(\d+)(w|d|h|m)/g)];
  if (!parts.length || parts.map((p) => p[0]).join('') !== s) throw new UserError('Write how long like 30m, 12h, 7d or 2w.');
  const t = parts.reduce((a, [, n, u]) => a + Number(n) * { w: 7 * DAY, d: DAY, h: 3600_000, m: 60_000 }[u], 0);
  if (t < 60_000) throw new UserError('At least 1 minute.');
  if (t > max) throw new UserError(`That's too long (up to ${Math.round(max / DAY)} days).`);
  return t;
}

async function tempRank(ctx, { user, rank, lengthMs, by, reason }) {
  const root = C.rootOf(ctx);
  const target = await root.roblox.resolveUser(user);
  if (!target) throw new UserError(`Couldn't find a Roblox user called "${user}".`);
  const membership = await root.roblox.getMembership(target.id);
  if (!membership) throw new UserError(`${target.name} isn't in the group.`);
  const roles = await root.roblox.getRoles();
  const want = roles.find((r) => String(r.rank) === String(rank) || r.name.toLowerCase() === String(rank).toLowerCase());
  if (!want) throw new UserError('Pick a rank from the list.');
  const prev = roles.find((r) => r.rank === membership.rank);
  if (!prev) throw new UserError("Couldn't find their current rank.");
  if (want.rank === prev.rank) throw new UserError(`They're already ${want.name}.`);
  const existing = ms(ctx).tempRanks.find((t) => !t.done && Number(t.robloxId) === Number(target.id));
  if (existing) throw new UserError(`They already have a temporary rank until <t:${Math.floor(existing.until / 1000)}:f>. Use /temprank end first.`);
  await root.roblox.setRole(target.id, want.id);
  const t = { id: newId(), robloxId: target.id, name: target.name, rank: want.rank, rankName: want.name, roleId: want.id, prevRoleId: prev.id, prevRank: prev.rank, prevName: prev.name, until: Date.now() + lengthMs, by: String(by), reason: String(reason || '').slice(0, 200), done: false };
  ms(ctx).tempRanks.push(t);
  ms(ctx).save();
  if (root.history) root.history.add(target.id, { action: 'Temporary rank', details: `${prev.name} → ${want.name} until ${new Date(t.until).toLocaleString('en-GB', { timeZone: 'Europe/London' })}${t.reason ? ` · ${t.reason}` : ''}`, name: target.name, moderatorTag: by });
  return t;
}

/** Ends temporary ranks that are due. Only puts them back if they still have the temporary rank. */
async function endTempRanks(ctx, client, now = Date.now(), onlyId = null) {
  const root = C.rootOf(ctx);
  const ended = [];
  for (const t of ms(ctx).tempRanks) {
    if (t.done || (onlyId ? t.id !== onlyId : t.until > now)) continue;
    if (isPanic(root)) break; // waits until the panic button is off
    // v52.1: Roblox not answering isn't "no longer in the group": keep it on the list and try again in a minute
    let m = null;
    delete t.error;
    try {
      m = await root.roblox.getMembership(t.robloxId);
      if (m && m.rank === t.rank) await root.roblox.setRole(t.robloxId, t.prevRoleId);
    } catch (err) {
      const outage = !err.status || err.status === 401 || err.status === 429 || err.status >= 500;
      if (outage) {
        if (onlyId) throw new UserError(`${t.name}'s rank couldn't be put back yet: ${err.message}`);
        console.warn(`[temporary ranks] Couldn't put ${t.name} back to ${t.prevName} yet: ${err.message}`);
        continue;
      }
      t.error = err.message;
    }
    t.done = true;
    if (m && m.rank === t.rank) {
      t.result = t.error ? `couldn't put back: ${t.error}` : `back to ${t.prevName}`;
    } else t.result = m ? 'rank had already changed, left alone' : 'no longer in the group';
    ended.push(t);
    if (root.history && !t.error) root.history.add(t.robloxId, { action: 'Temporary rank ended', details: t.result, name: t.name, moderatorTag: 'Automatic' });
  }
  if (ended.length) {
    ms(ctx).save();
    await C.post(client, root.config.logChannelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.neutral).setTitle('Temporary ranks ended').setDescription(ended.map((t) => `• **${esc(t.name)}**: ${t.rankName} ended, ${t.result}`).join('\n').slice(0, 4000))] }, { keep: 1440 });
  }
  return ended;
}

// ---------------------------------------------------------------- temporary Discord roles

async function tempRole(ctx, { member, roleId, lengthMs, by }) {
  if (!member || !member.roles) throw new UserError('Pick someone in this server.');
  await member.roles.add(roleId, `Temporary role (${by})`);
  const t = { id: newId(), guildId: member.guild.id, userId: member.id, roleId: String(roleId), until: Date.now() + lengthMs, by: String(by), done: false };
  ms(ctx).tempRoles.push(t);
  ms(ctx).save();
  return t;
}

async function endTempRoles(ctx, client, now = Date.now()) {
  let n = 0;
  for (const t of ms(ctx).tempRoles) {
    if (t.done || t.until > now) continue;
    const guild = client && client.guilds ? client.guilds.cache.get(t.guildId) : null;
    try {
      const m = guild ? await findMember(guild, t.userId) : null;
      if (m) await m.roles.remove(t.roleId, 'Temporary role ended');
    } catch (err) {
      // v52.1: tried again each minute for a day (it used to be given up on straight away, so they kept the role)
      t.firstTry = t.firstTry || now;
      if (err.code !== 10011 && now - t.firstTry < DAY) continue;
      if (err.code !== 10011) console.warn(`[temporary roles] Couldn't take a temporary role away: ${err.message}`);
    }
    t.done = true;
    n += 1;
  }
  if (n) ms(ctx).save();
  return n;
}

// ---------------------------------------------------------------- role panels

function panelMessage(p, guild) {
  const name = (id) => (guild && guild.roles && guild.roles.cache && guild.roles.cache.get(id) ? guild.roles.cache.get(id).name : 'Role');
  const buttons = p.roles.map((id) => C.btn(`ao|rolepanel|toggle|${p.id}.${id}`, name(id).slice(0, 70)));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(C.row(...buttons.slice(i, i + 5)));
  return { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle(p.title).setDescription(`${p.text ? `${esc(p.text)}\n\n` : ''}Press a button to get the role. Press it again to remove it.`)], components: rows };
}

function makePanel(ctx, { guild, title, text, roleIds, botMember }) {
  const ids = [...new Set(roleIds)].slice(0, 10);
  if (!ids.length) throw new UserError('Mention at least one role, e.g. @Game Updates @Events.');
  for (const id of ids) {
    const role = guild.roles.cache.get(id);
    if (!role) throw new UserError('One of those roles no longer exists.');
    if (role.managed || id === guild.id) throw new UserError(`${role.name} can't be given out with buttons.`);
    if (role.permissions && role.permissions.has && (role.permissions.has('Administrator') || role.permissions.has('ManageGuild') || role.permissions.has('BanMembers') || role.permissions.has('KickMembers') || role.permissions.has('ManageMessages') || role.permissions.has('ManageRoles'))) throw new UserError(`${role.name} has moderator powers, so it can't be on a self-serve panel.`);
    if (botMember && botMember.roles && botMember.roles.highest && role.position >= botMember.roles.highest.position) throw new UserError(`Move the bot's role above ${role.name} in Server Settings > Roles first.`);
  }
  const p = { id: newId(), guildId: guild.id, title: String(title || 'Pick your roles').slice(0, 100), text: String(text || '').slice(0, 500), roles: ids };
  ms(ctx).panels.push(p);
  ms(ctx).save();
  return p;
}

async function togglePanelRole(ctx, panelId, roleId, member) {
  const p = ms(ctx).panels.find((x) => x.id === panelId);
  if (!p || !p.roles.includes(roleId)) throw new UserError('That button no longer works. Ask a mod to post the panel again.');
  const has = member.roles.cache.has(roleId);
  if (has) await member.roles.remove(roleId, 'Role panel');
  else await member.roles.add(roleId, 'Role panel');
  return !has;
}

// ---------------------------------------------------------------- group wall guard

async function checkWall(ctx, client) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('wallguard')) return [];
  const s = root.addons.settings('wallguard');
  const store = ms(ctx);
  const posts = await root.roblox.getWallPosts();
  const first = !store.wall.started;
  const { checkText } = require('../extras/safety');
  const removed = [];
  for (const p of posts) {
    const key = String(p.id);
    if (store.wall.seen.includes(key)) continue;
    store.wall.seen.push(key);
    if (first && !s.cleanOld) continue;
    const body = String(p.body || '');
    const r = checkText(body, { freeRobux: true });
    const anyLink = s.noLinks && r.links.length > 0;
    if (!r.scam && !anyLink) continue;
    let ok = true;
    try {
      await root.roblox.deleteWallPost(p.id);
    } catch (err) {
      ok = false;
      if (require('../outbox').notAnswering(err)) {
        store.wall.seen = store.wall.seen.filter((x) => x !== key); // v52.2: Roblox isn't answering: try again next time
        continue;
      }
    }
    removed.push({ id: p.id, poster: p.poster && p.poster.user ? p.poster.user.username : '?', posterId: p.poster && p.poster.user ? p.poster.user.userId : null, why: r.scam ? r.why : 'a link', ok });
  }
  store.wall.started = store.wall.started || Date.now();
  store.save();
  if (removed.length) {
    const lines = removed.map((x) => `• **${esc(x.poster)}**: ${x.ok ? 'removed' : "couldn't remove (check the bot's group permissions)"} (${x.why})`);
    await C.post(client, s.channelId || root.config.logChannelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle('🧹 Group wall posts removed').setDescription(lines.join('\n').slice(0, 4000)).setTimestamp()] });
  }
  return removed;
}

module.exports = { isPanic, installPanicGuard, setPanic, parseLength, tempRank, endTempRanks, tempRole, endTempRoles, panelMessage, makePanel, togglePanelRole, checkWall };
