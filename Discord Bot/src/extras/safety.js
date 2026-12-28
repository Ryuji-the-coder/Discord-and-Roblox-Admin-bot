'use strict';

/** Scam link blocker, raid protection, rank watch and the "staff needed" ping. */

const { PermissionFlagsBits, GuildVerificationLevel } = require('discord.js');
const C = require('../staffplus/common');
const { xs } = require('./store');

const { esc } = C;

// ---------------------------------------------------------------- scam links

const OFFICIAL = ['roblox.com', 'rbxcdn.com', 'ro.blox.com', 'robloxlabs.com', 'rbx.com', 'roblox.qq.com', 'discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.new', 'discord.gift', 'tenor.com', 'giphy.com', 'steamcommunity.com', 'steampowered.com'];
const BAIT = /(free|claim|get|win|earn)\W{0,3}(\d+\s*k?\s*)?(robux|rbx|r\$)|robux\s*(generator|giveaway|hack|for\s*free)|(nitro)\W{0,3}(free|gift|giveaway)|free\W{0,3}(nitro|headless|korblox|limiteds?)/i;
const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>()]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|gg|io|me|xyz|top|site|online|club|link|ru|ga|cf|tk|ml|gq|us|co|info|app|shop|live|pro|vip|fun|icu|cc|ws|biz|store|gift|click|ly|gl|to|gd|cx|su|pw|sh|lol|uk|de|fr|es)(?:\/[^\s<>()]*)?)/gi;

function hostOf(raw) {
  let s = String(raw).trim().replace(/[)>.,!?'"]+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    return new URL(s).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

const isUnder = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** Turns look-alike letters into plain ones: rob1ox -> roblox, d1sc0rd -> discord. */
function plain(host) {
  return host.replace(/[1il|!]/g, 'l').replace(/0/g, 'o').replace(/3/g, 'e').replace(/5/g, 's').replace(/[^a-z]/g, '');
}

/**
 * Checks a message. Returns { scam: bool, why, links } where links are the outside links in it.
 * allow: extra domains that are always fine.
 */
function checkText(text, { allow = [], freeRobux = true } = {}) {
  const links = [];
  for (const m of String(text || '').matchAll(URL_RE)) {
    const host = hostOf(m[0]);
    if (host && host.includes('.')) links.push(host);
  }
  const fine = (h) => OFFICIAL.some((d) => isUnder(h, d)) || allow.some((d) => d && isUnder(h, d));
  for (const h of links) {
    if (fine(h)) continue;
    const p = plain(h);
    if (h.startsWith('xn--') || h.includes('.xn--')) return { scam: true, why: `a disguised web address (${h})`, links };
    if (/r[o0]bl[o0]x|rblx|robux|roblx/.test(p) || /roblox|robux/.test(h.replace(/[^a-z]/g, ''))) return { scam: true, why: `a fake Roblox website (${h})`, links };
    if (/discord|dlscord|disc0rd|discrod|dicsord/.test(p)) return { scam: true, why: `a fake Discord website (${h})`, links };
    if (/steamc[o]mm|steamcornm|stearnc|steamcommunlty/.test(p)) return { scam: true, why: `a fake Steam website (${h})`, links };
  }
  const outside = links.filter((h) => !fine(h));
  if (freeRobux && BAIT.test(String(text)) && (outside.length || /\b(dm|message)\s+me\b|check\s+(my\s+)?(bio|profile)/i.test(String(text)))) {
    return { scam: true, why: '"free Robux" bait', links };
  }
  return { scam: false, why: '', links: outside };
}

function isStaffMember(member, config) {
  if (!member) return false;
  if (member.permissions && member.permissions.has && (member.permissions.has(PermissionFlagsBits.ManageMessages) || member.permissions.has(PermissionFlagsBits.Administrator))) return true;
  const ids = [...(config.hostRoleIds || []), ...(config.groupModRoleIds || []), ...(config.rankingRoleIds || [])];
  return Boolean(member.roles && member.roles.cache && ids.some((id) => member.roles.cache.has(id)));
}

/** messageCreate: delete scams, time out the poster, tell mods. Returns what it did (for tests). */
async function onMessage(ctx, client, message) {
  if (!message || !message.guild || (message.author && message.author.bot) || !ctx.addons.enabled('scamguard')) return null;
  const s = ctx.addons.settings('scamguard');
  const member = message.member;
  if (isStaffMember(member, ctx.config)) return null;
  const allow = String(s.allowList || '').split(/[\s,]+/).map((d) => d.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean);
  let r = checkText(message.content, { allow, freeRobux: s.freeRobux });
  let soft = false;
  if (!r.scam && s.newLinkDays > 0 && r.links.length && member && member.joinedTimestamp && Date.now() - member.joinedTimestamp < s.newLinkDays * 86_400_000) {
    r = { scam: true, why: `a link from someone who joined less than ${s.newLinkDays} day${s.newLinkDays === 1 ? '' : 's'} ago`, links: r.links };
    soft = true;
  }
  if (!r.scam) return null;
  await message.delete().catch(() => {});
  let timedOut = false;
  if (!soft && s.timeoutMinutes > 0 && member && typeof member.timeout === 'function' && member.moderatable !== false) {
    timedOut = await member.timeout(s.timeoutMinutes * 60_000, `Scam link blocker: ${r.why}`).then(() => true, () => false);
  }
  await C.dm(client, message.author.id, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle('Your message was removed').setDescription(soft ? `New members can't post links in **${esc(message.guild.name)}** yet. Try again in a few days.` : `Your message in **${esc(message.guild.name)}** looked like a scam (${r.why}), so it was removed.${timedOut ? ` You've been timed out for ${s.timeoutMinutes} minutes.` : ''}\n\nIf your account was hacked, change your password and turn on 2-step verification.`)] });
  const shown = String(message.content || '').replace(/https?:\/\//gi, 'hxxp://').replace(/\./g, '[.]').slice(0, 900);
  const channelId = s.alertChannelId || ctx.config.logChannelId;
  await C.post(client, channelId, {
    embeds: [new C.EmbedBuilder().setColor(soft ? C.COLORS.neutral : C.COLORS.danger).setTitle(soft ? '🔗 Link from a new member removed' : '🛡️ Scam message removed')
      .setDescription(`**From:** <@${message.author.id}> (${esc(message.author.tag || message.author.username)})\n**Where:** <#${message.channelId}>\n**Why:** ${r.why}${timedOut ? `\n**Timed out:** ${s.timeoutMinutes} minutes` : ''}\n\`\`\`\n${shown.replace(/`/g, "'")}\n\`\`\``).setTimestamp()],
  });
  return { removed: true, why: r.why, timedOut, soft };
}

// ---------------------------------------------------------------- raid protection

const recentJoins = new Map(); // guildId -> [times]

async function lockdown(ctx, client, guild, { minutes, by = 'Raid protection', why = '' }) {
  const store = xs(ctx);
  const cur = store.raid[guild.id];
  if (cur && cur.lockedUntil > Date.now()) {
    cur.lockedUntil = Math.max(cur.lockedUntil, Date.now() + minutes * 60_000);
    store.save();
    return false;
  }
  const prevLevel = cur && cur.raised ? cur.prevLevel : guild.verificationLevel; // v52.2: still raised from the last lockdown? Keep the real level
  // v52.1: noted before asking Discord, so other accounts joining in the same second don't lock it (and post) again
  const lock = { lockedUntil: Date.now() + minutes * 60_000, prevLevel, by, raised: true };
  store.raid[guild.id] = lock;
  store.save();
  const ok = await guild.setVerificationLevel(GuildVerificationLevel.High, `Lockdown: ${why || by}`).then(() => true, () => false);
  if (!ok) {
    lock.raised = false;
    store.save();
  }
  const s = ctx.addons.settings('raidguard');
  await C.post(client, s.alertChannelId || ctx.config.logChannelId, {
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.danger).setTitle('🚨 Server locked down').setDescription(`${why ? `${why}\n\n` : ''}${ok ? 'New members now need to have been in the server for 10 minutes before they can talk (verification level: High).' : "Couldn't raise the verification level: give the bot **Manage Server**."}${s.timeoutNew ? ' Accounts that join during the lockdown are timed out.' : ''}\n\nEnds <t:${Math.floor((Date.now() + minutes * 60_000) / 1000)}:R>. Type \`/raid unlock\` to end it now.`).setTimestamp()],
  }, { keep: 60 });
  return true;
}

const ending = new Set(); // servers being unlocked right now, so it's never done (or posted) twice
async function unlock(ctx, client, guild, by = 'Automatic') {
  if (ending.has(guild.id)) return false;
  ending.add(guild.id);
  try {
    return await doUnlock(ctx, client, guild, by);
  } finally {
    ending.delete(guild.id);
  }
}

async function doUnlock(ctx, client, guild, by) {
  const store = xs(ctx);
  const cur = store.raid[guild.id];
  if (!cur) return false;
  let stuck = false;
  if (cur.raised && cur.prevLevel !== undefined && cur.prevLevel !== null) {
    try {
      await guild.setVerificationLevel(cur.prevLevel, 'Lockdown over');
    } catch (err) {
      if (require('../outbox').notAnswering(err)) {
        // v52.2: Discord isn't answering. Keep the note, so it's tried again every minute (it used to stay locked for good)
        cur.lockedUntil = Math.min(cur.lockedUntil, Date.now());
        store.save();
        return false;
      }
      stuck = true;
    }
  }
  if (store.raid[guild.id] === cur) delete store.raid[guild.id];
  store.save();
  const s = ctx.addons.settings('raidguard');
  await C.post(client, s.alertChannelId || ctx.config.logChannelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle('✅ Lockdown over').setDescription(stuck ? `The lockdown is over (${by}), but Discord wouldn't let the bot lower the verification level. Set it yourself: Server Settings > Safety Setup.` : `The server is back to normal (${by}).`)] }, { keep: 720 });
  return true;
}

async function onJoinRaid(ctx, client, member, now = Date.now()) {
  if (!ctx.addons.enabled('raidguard') || member.user.bot) return null;
  const s = ctx.addons.settings('raidguard');
  const gid = member.guild.id;
  const list = (recentJoins.get(gid) || []).filter((t) => now - t < s.seconds * 1000);
  list.push(now);
  recentJoins.set(gid, list);
  const store = xs(ctx);
  const locked = store.raid[gid] && store.raid[gid].lockedUntil > now;
  if (locked) {
    if (s.timeoutNew && typeof member.timeout === 'function') await member.timeout(Math.min(s.lockMinutes, 1440) * 60_000, 'Joined during a raid lockdown').catch(() => {});
    return 'timed-out';
  }
  if (list.length >= s.joins) {
    await lockdown(ctx, client, member.guild, { minutes: s.lockMinutes, why: `${list.length} accounts joined in ${s.seconds} seconds.` });
    if (s.timeoutNew && typeof member.timeout === 'function') await member.timeout(Math.min(s.lockMinutes, 1440) * 60_000, 'Joined during a raid').catch(() => {});
    return 'locked';
  }
  return null;
}

async function endDueLockdowns(ctx, client, now = Date.now()) {
  const { ourServerIds, scopeCtx } = require('../servers');
  let n = 0;
  for (const [gid, r] of Object.entries(xs(ctx).raid)) {
    if (r.lockedUntil > now) continue;
    const guild = client && client.guilds ? client.guilds.cache.get(gid) : null;
    const sctx = ourServerIds(ctx).includes(gid) ? scopeCtx(ctx, gid) : ctx;
    if (guild) await unlock(sctx, client, guild, 'time is up');
    else {
      delete xs(ctx).raid[gid];
      xs(ctx).save();
    }
    n += 1;
  }
  return n;
}

// ---------------------------------------------------------------- rank watch

const WATCH = /rank|remove|kick|ban|spend|payout|owner|role|funds|delete/i;

function describeEntry(e) {
  const d = e.description || {};
  const who = d.TargetName || d.Target || d.TargetUserName || (d.TargetId ? `user ${d.TargetId}` : '');
  const type = String(e.actionType || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  if (/rank/i.test(type) && (d.OldRoleSetName || d.NewRoleSetName)) return `${type}: ${who} ${d.OldRoleSetName || '?'} → ${d.NewRoleSetName || '?'}`;
  if (/spend|payout/i.test(type) && d.Amount) return `${type}: ${d.Amount} Robux${who ? ` to ${who}` : ''}`;
  return `${type}${who ? `: ${who}` : ''}`;
}

/** Checks the group audit log for changes made outside the bot. Returns the new entries it reported. */
async function checkRankWatch(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('rankwatch')) return [];
  const s = root.addons.settings('rankwatch');
  const store = xs(ctx);
  const rw = store.rankwatch;
  const self = await root.roblox.getSelf().catch(() => null);
  const { entries } = await root.roblox.getAuditLog({ limit: 50 });
  const ignore = new Set(String(s.ignore || '').split(/[\s,]+/).map((x) => x.toLowerCase()).filter(Boolean));
  const first = !rw.lastAt;
  const fresh = [];
  for (const e of entries) {
    const at = Date.parse(e.created) || 0;
    const actor = e.actor && e.actor.user ? e.actor.user : {};
    const key = `${at}:${actor.userId}:${e.actionType}:${JSON.stringify(e.description || {}).slice(0, 80)}`;
    if (rw.seen.includes(key)) continue;
    rw.seen.push(key);
    if (first || now - at > 6 * 3600_000) continue; // the first look only remembers what's there
    if (!WATCH.test(String(e.actionType || ''))) continue;
    if (self && Number(actor.userId) === Number(self.id)) continue; // the bot itself
    if (ignore.has(String(actor.username || '').toLowerCase())) continue;
    fresh.push({ at, actorId: actor.userId, actor: actor.username || `user ${actor.userId}`, text: describeEntry(e) });
  }
  rw.lastAt = now;
  store.save();
  if (!fresh.length) return [];
  fresh.sort((a, b) => a.at - b.at);
  const channelId = s.channelId || root.config.logChannelId;
  const lines = fresh.slice(0, 25).map((f) => `• <t:${Math.floor(f.at / 1000)}:t> **${esc(f.actor)}** ${esc(f.text)}`);
  await C.post(client, channelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle('👀 Changed on the Roblox website (not through the bot)').setDescription(lines.join('\n') + (fresh.length > 25 ? `\n…and ${fresh.length - 25} more` : '')).setTimestamp()] }, { keep: 1440 });
  // Bursts: lots done by one person in 10 minutes
  if (s.burst > 0) {
    const counts = {};
    for (const f of fresh) if (now - f.at < 10 * 60_000) counts[f.actor] = (counts[f.actor] || 0) + 1;
    for (const [actor, n] of Object.entries(counts)) {
      if (n < s.burst || !store.once(`burst:${actor}:${Math.floor(now / 600_000)}`)) continue;
      const text = `**${esc(actor)}** made **${n}** changes on the Roblox website in the last few minutes (ranks, bans, removals or funds). If that wasn't expected, their account may be hacked: remove their rank's permissions in the group straight away.`;
      await C.post(client, channelId, { content: '@here', embeds: [new C.EmbedBuilder().setColor(C.COLORS.danger).setTitle('🚨 Lots of changes at once').setDescription(text)], allowedMentions: { parse: ['everyone'] } }, { keep: 720 });
      if (s.dmOwner && typeof root.ownerDiscordId === 'function') await C.dm(client, root.ownerDiscordId(), { embeds: [new C.EmbedBuilder().setColor(C.COLORS.danger).setTitle('🚨 Lots of changes at once').setDescription(text)] }, { keep: 720 });
      if (root.push) await root.push.notify('logins', { title: 'Rank watch', body: `${actor} made ${n} changes on the Roblox website`, url: '/' }).catch(() => {});
    }
  }
  return fresh;
}

// ---------------------------------------------------------------- staff needed

/** Pings on-call staff when the game is busy and few staff are in it. Returns { pinged, players, staff } or null. */
async function checkStaffNeeded(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('staffneeded')) return null;
  const s = root.addons.settings('staffneeded');
  const store = xs(ctx);
  if (now - (store.staffneeded.lastAt || 0) < s.cooldown * 60_000) return null;
  const t = C.londonParts(now).time;
  if (s.quietFrom && s.quietTo && (s.quietFrom <= s.quietTo ? t >= s.quietFrom && t < s.quietTo : t >= s.quietFrom || t < s.quietTo)) return null;
  if (!root.cloud || !root.cloud.configured) return null;
  const { liveServers } = require('../liveServers');
  const live = await liveServers(root).catch(() => null);
  if (!live || !Array.isArray(live.games)) return null;
  const inGame = live.games.filter((g) => g.reporting).flatMap((g) => g.servers.flatMap((sv) => sv.players || []));
  if (!live.games.some((g) => g.reporting)) return null;
  const { staffList } = require('../addons/attendance');
  const team = await staffList(root).catch(() => null);
  if (!team) return null; // v52.2: Roblox isn't answering: "can't tell who's staff" isn't "no staff"
  const staffIds = new Set(team.map((p) => Number(p.id)));
  const staffIn = inGame.filter((p) => staffIds.has(Number(p.id)));
  const players = inGame.length;
  if (players < s.minPlayers || staffIn.length > s.maxStaff) return { pinged: false, players, staff: staffIn.length };
  // On-call staff (from /staff oncall), not already in the game, not on leave
  const people = root.staffplus ? root.staffplus.people : {};
  const here = new Set(staffIn.map((p) => String(p.id)));
  const mentions = Object.entries(people)
    .filter(([k, p]) => p.oncall && !here.has(k) && !(root.loa && root.loa.activeFor(Number(k), now, now)))
    .map(([k]) => C.discordOf(root, k)).filter(Boolean);
  const content = [s.roleId ? `<@&${s.roleId}>` : '', ...mentions.map((d) => `<@${d}>`)].filter(Boolean).join(' ');
  store.staffneeded.lastAt = now;
  store.save();
  await C.post(client, s.channelId, {
    content: content || undefined,
    embeds: [new C.EmbedBuilder().setColor(C.COLORS.warn).setTitle('☕ Staff needed in the cafe!').setDescription(`**${players}** player${players === 1 ? '' : 's'} in the game and only **${staffIn.length}** staff${staffIn.length ? ` (${staffIn.map((p) => esc(p.name)).join(', ')})` : ''}. If you're free, hop in and help out!`).setTimestamp()],
    allowedMentions: { users: mentions, roles: s.roleId ? [s.roleId] : [], parse: [] },
  });
  return { pinged: true, players, staff: staffIn.length, mentions };
}

module.exports = { checkText, hostOf, onMessage, isStaffMember, lockdown, unlock, onJoinRaid, endDueLockdowns, recentJoins, checkRankWatch, describeEntry, checkStaffNeeded };
