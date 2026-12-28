'use strict';

/**
 * Hosting shifts and training sessions.
 *
 * Used by /host in Discord and by the dashboard. One call:
 *   1. shows an announcement in your main game ("Alex is hosting a shift!"),
 *   2. posts in your Discord announcements channel, pinging a role if you set one.
 */

const { EmbedBuilder, PermissionFlagsBits, escapeMarkdown } = require('discord.js');
const { UserError } = require('./errors');
const { COLORS } = require('./util');

const SESSION_TYPES = {
  shift: {
    label: 'Shift',
    gameTitle: 'Shift starting',
    discordTitle: '☕ Shift starting!',
    game: (host, when) => `${host} is hosting a shift${when}! Come and work at the cafe.`,
    discord: 'Come and work a shift at the cafe. Staff, get ready to serve!',
    color: 0xe67e22,
  },
  training: {
    label: 'Training session',
    gameTitle: 'Training session',
    discordTitle: '🎓 Training session!',
    game: (host, when) => `${host} is hosting a training session${when}! Join the Training Centre to take part.`,
    discord: 'Want to rank up? Join the training session and learn the ropes.',
    color: 0x3498db,
  },
};
const STARTS_IN = [0, 5, 10, 15, 30]; // minutes; 0 = now
const COOLDOWN_MS = 3 * 60_000; // the same kind of session can't be announced twice within 3 minutes

const lastHosted = new Map(); // type -> { at, host }

function gameLink(game) {
  return game && game.rootPlaceId ? `https://www.roblox.com/games/${game.rootPlaceId}` : null;
}

/**
 * The host as { name, id, displayName }. host can be a Roblox account ({ id, name })
 * or just a name (someone who hasn't linked Roblox: no picture then).
 */
async function resolveHost(ctx, host) {
  if (host && typeof host === 'object' && host.id) {
    const user = await Promise.resolve().then(() => ctx.roblox.getUserById(host.id)).catch(() => null);
    return { id: Number(host.id), name: (user && user.name) || String(host.name), displayName: (user && user.displayName) || host.displayName || String(host.name) };
  }
  const name = String((host && host.name) || host || '').trim().slice(0, 40);
  return { id: null, name, displayName: name };
}

/**
 * Announces a session. Returns { game: 'sent' | 'off' | 'failed', discord: { url, channel } | null, problems: [] }.
 * Throws a UserError for anything the person needs to fix first.
 */
async function hostSession(ctx, client, { type, host, startsIn = 0, note = '', by = '', source = '', team = null }) {
  const kind = SESSION_TYPES[type];
  if (!kind) throw new UserError('Pick a shift or a training session.');
  const minutes = Number(startsIn);
  if (!STARTS_IN.includes(minutes)) throw new UserError('Pick when it starts.');
  const cleanNote = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  const who = await resolveHost(ctx, host);
  const hostName = who.name;
  if (!hostName) throw new UserError('Who is hosting?');
  require('./features/staff').checkCanHost(ctx.rootCtx || ctx, who); // Staff training: a required training to host
  // "Display (@username)", or just the name when they're the same or there's no Roblox account.
  const shownName = who.id && who.displayName && who.displayName !== who.name ? `${who.displayName} (@${who.name})` : who.id ? `@${who.name}` : who.name;
  const profile = who.id ? `https://www.roblox.com/users/${who.id}/profile` : null;

  const last = lastHosted.get(type);
  if (last && Date.now() - last.at < COOLDOWN_MS) {
    const ago = Math.max(1, Math.round((Date.now() - last.at) / 60_000));
    throw new UserError(`A ${kind.label.toLowerCase()} was announced ${ago} minute${ago === 1 ? '' : 's'} ago by ${last.host}. Wait a few minutes before announcing another.`);
  }

  const channelId = require('./servers').rootOf(ctx).config.announcementChannelId; // sessions are always announced in the main server
  const gameOn = Boolean(ctx.cloud && ctx.cloud.configured && ctx.config.universeId);
  if (!channelId && !gameOn) throw new UserError('Set ANNOUNCEMENT_CHANNEL_ID (and ROBLOX_API_KEY for the game) in settings.txt so the bot knows where to announce.');

  const startsAt = minutes ? Date.now() + minutes * 60_000 : null;
  const problems = [];
  lastHosted.set(type, { at: Date.now(), host: hostName });

  // 1. In the main game
  let game = 'off';
  if (gameOn) {
    const when = minutes ? ` in ${minutes} minutes` : '';
    const text = `${kind.game(hostName, when)}${cleanNote ? ` ${cleanNote}` : ''}`.slice(0, 200);
    try {
      const hostInfo = who.id ? { hostUserId: who.id, hostName: who.name, hostDisplayName: String(who.displayName).slice(0, 40) } : {};
      await ctx.cloud.publish({ action: 'announce', title: kind.gameTitle, text, ...hostInfo });
      game = 'sent';
    } catch (err) {
      game = 'failed';
      problems.push(`Game announcement failed: ${err.message}`);
    }
  }

  // 2. In the Discord announcements channel
  let discord = null;
  if (channelId) {
    const channel = client && client.channels ? await client.channels.fetch(channelId).catch(() => null) : null;
    if (!channel || typeof channel.send !== 'function') {
      problems.push("Couldn't find the ANNOUNCEMENT_CHANNEL_ID channel in Discord.");
    } else {
      const me = channel.guild && channel.guild.members ? channel.guild.members.me : null;
      const perms = me && typeof channel.permissionsFor === 'function' ? channel.permissionsFor(me) : null;
      if (perms && !perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        problems.push(`The bot can't post in #${channel.name}. Give its role View Channel, Send Messages and Embed Links there.`);
      } else {
        const where = type === 'training' && ctx.config.trainingUniverseId ? ctx.config.trainingUniverseId : ctx.config.universeId;
        const g = where ? await ctx.roblox.getGame(where).catch(() => null) : null;
        const link = gameLink(g);
        const picture = who.id ? await Promise.resolve().then(() => ctx.roblox.getHeadshot(who.id)).catch(() => null) : null;
        const e = new EmbedBuilder()
          .setColor(kind.color)
          .setTitle(kind.discordTitle)
          .setDescription(`**${escapeMarkdown(shownName)}** is hosting a ${kind.label.toLowerCase()}. ${kind.discord}`)
          .addFields(
            { name: 'Host', value: profile ? `[${escapeMarkdown(shownName).replace(/[[\]]/g, '')}](${profile})` : escapeMarkdown(shownName), inline: true },
            { name: 'Starts', value: startsAt ? `<t:${Math.floor(startsAt / 1000)}:R> (<t:${Math.floor(startsAt / 1000)}:t>)` : 'Now', inline: true },
          )
          .setTimestamp();
        if (picture) {
          e.setAuthor({ name: shownName, iconURL: picture, url: profile || undefined });
          e.setThumbnail(picture);
        }
        if (link) e.addFields({ name: 'Where', value: `[${g.name}](${link})`, inline: true });
        // Staff who claimed a spot on a booked slot
        const personLink = (p) => (p.id ? `[${escapeMarkdown(p.name)}](https://www.roblox.com/users/${p.id}/profile)` : escapeMarkdown(p.name));
        if (team && team.cohost) e.addFields({ name: 'Co-host', value: personLink(team.cohost), inline: true });
        if (team && team.helpers && team.helpers.length) e.addFields({ name: 'Helpers', value: team.helpers.map(personLink).join(', ').slice(0, 1000) });
        if (cleanNote) e.addFields({ name: 'Notes', value: cleanNote });
        const mainConfig = require('./servers').rootOf(ctx).config;
        const ping = type === 'training' ? mainConfig.trainingPingRoleId : mainConfig.shiftPingRoleId;
        try {
          const msg = await channel.send({
            content: ping ? `<@&${ping}>` : undefined,
            embeds: [e],
            allowedMentions: { roles: ping ? [ping] : [], parse: [] },
          });
          discord = { url: msg && msg.url ? msg.url : null, channel: channel.name };
        } catch (err) {
          // v52.2: the game heard it but Discord isn't answering: the post goes out when it is, if the session is still on
          const outbox = require('./outbox');
          const kept = game === 'sent' && outbox.notAnswering(err) && outbox.keep({ kind: 'post', to: String(channelId), payload: { content: ping ? `<@&${ping}>` : undefined, embeds: [e], allowedMentions: { roles: ping ? [ping] : [], parse: [] } } }, (minutes || 0) + 20);
          problems.push(kept ? "Discord isn't answering, so the Discord post will go out as soon as it is." : `Discord post failed: ${err.message}`);
        }
      }
    }
  }

  if (game !== 'sent' && !discord) {
    lastHosted.delete(type); // nothing went out, so don't block a retry
    throw Object.assign(new UserError(`Nothing could be announced. ${problems.join(' ')}`.trim()), { nothingSent: true });
  }
  // Remember it for the dashboard's "Recent sessions", "Top hosts" and "End a session".
  if (ctx.sessionLog) {
    try {
      ctx.sessionLog.add({ type, host: who, by, note: cleanNote, startsAt, source, team });
    } catch (err) {
      console.warn(`[sessions] Couldn't save the session log: ${err.message}`);
    }
  }
  return { game, discord, problems, label: kind.label, startsAt, host: who };
}

/** One line for replies and the log. */
function hostSummary(r) {
  const parts = [];
  if (r.game === 'sent') parts.push('announced in the game');
  if (r.discord) parts.push(`posted in #${r.discord.channel}`);
  return `${r.label} ${parts.join(' and ')}${r.startsAt ? `, starting <t:${Math.floor(r.startsAt / 1000)}:R>` : ''}.`;
}

/** For tests. */
function resetHosting() {
  lastHosted.clear();
}

module.exports = { SESSION_TYPES, STARTS_IN, COOLDOWN_MS, hostSession, hostSummary, resetHosting };
