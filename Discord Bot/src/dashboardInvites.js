'use strict';

/**
 * Invites to the web dashboard, sent through Discord.
 *
 * An admin types a Discord username or ID. The bot DMs that person a one-time
 * link (valid 48 hours). Opening it shows a page where they pick their own
 * dashboard username and password; the account gets the access the admin chose.
 *
 * Only a hash of each link's secret is saved (data/dashboard-invites.json),
 * so the file can't be used to make accounts.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EmbedBuilder } = require('discord.js');
const { UserError } = require('./errors');
const { COLORS } = require('./util');

const INVITE_MS = 48 * 3_600_000;
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

class InviteStore {
  constructor(file) {
    this.file = file;
    this.invites = {}; // hash(secret) -> { id, discordId, discordName, perms, preset, by, created, expires }
    this.invites = require('./jsonFile').readRecord(file, 'no invites');
    this.prune();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = require('./jsonFile').tempFor(this.file);
    fs.writeFileSync(temp, JSON.stringify(this.invites, null, 2), { mode: 0o600 });
    fs.renameSync(temp, this.file);
  }

  prune() {
    let changed = false;
    for (const [h, inv] of Object.entries(this.invites)) {
      if (!inv || inv.expires < Date.now()) {
        delete this.invites[h];
        changed = true;
      }
    }
    if (changed) this.save();
  }

  /** Makes an invite and returns its secret (only ever shown in the link). */
  create({ discordId, discordName, perms, preset, by }) {
    this.prune();
    // One open invite per person: a new one replaces the old link.
    for (const [h, inv] of Object.entries(this.invites)) if (inv.discordId === String(discordId)) delete this.invites[h];
    const secret = crypto.randomBytes(24).toString('base64url');
    const invite = { id: crypto.randomBytes(6).toString('hex'), discordId: String(discordId), discordName, perms: [...perms], preset, by, created: Date.now(), expires: Date.now() + INVITE_MS };
    this.invites[hash(secret)] = invite;
    this.save();
    return { secret, invite };
  }

  /** The open invite for a link secret, or null if it's wrong, used or expired. */
  find(secret) {
    if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(secret)) return null;
    const inv = this.invites[hash(secret)];
    return inv && inv.expires > Date.now() ? inv : null;
  }

  use(secret) {
    delete this.invites[hash(secret)];
    this.save();
  }

  cancel(id) {
    for (const [h, inv] of Object.entries(this.invites)) {
      if (inv.id === id) {
        delete this.invites[h];
        this.save();
        return inv;
      }
    }
    return null;
  }

  list() {
    this.prune();
    return Object.values(this.invites).sort((a, b) => b.created - a.created).map((i) => ({ id: i.id, discordId: i.discordId, discordName: i.discordName, preset: i.preset, perms: i.perms.length, by: i.by, created: i.created, expires: i.expires }));
  }
}

/** v52.2: "Discord isn't answering" is said as that, not as "nobody with that name". */
function notNow(err) {
  if (require('./outbox').notAnswering(err)) throw new UserError("Discord isn't answering right now. Try again in a minute.");
  return null;
}

/**
 * Finds a member of your Discord server from what an admin typed:
 * an ID (123...), a mention (<@123...>), or a username / display name.
 */
async function findDiscordMember(ctx, client, input) {
  const text = String(input || '').trim().replace(/#\d{4}$/, '');
  if (!text) throw new UserError('Type their Discord username or user ID.');
  const guild = client && client.guilds ? client.guilds.cache.get(ctx.config.serverId) || (await client.guilds.fetch(ctx.config.serverId).catch(() => null)) : null;
  if (!guild) throw new UserError("The bot can't see your Discord server right now.");

  const idMatch = /^<@!?(\d{15,25})>$/.exec(text) || /^(\d{15,25})$/.exec(text);
  let member = null;
  if (idMatch) {
    member = await guild.members.fetch(idMatch[1]).catch(notNow);
    if (!member) throw new UserError(`Nobody with the Discord ID ${idMatch[1]} is in your Discord server. They need to be in the server so the bot can message them.`);
  } else {
    const query = text.replace(/^@/, '');
    if (query.length < 2 || query.length > 32) throw new UserError("That doesn't look like a Discord username.");
    const found = await guild.members.search({ query, limit: 10 }).catch(notNow);
    const list = found ? [...found.values()].filter((m) => !m.user.bot) : [];
    const lower = query.toLowerCase();
    // Be strict: an invite gives dashboard access, so never guess between people.
    const byUsername = list.filter((m) => m.user.username.toLowerCase() === lower);
    const byShownName = list.filter((m) => [m.user.globalName, m.nickname].some((n) => n && n.toLowerCase() === lower));
    if (byUsername.length === 1) member = byUsername[0];
    else if (list.length === 1 && byShownName.length === 1) member = byShownName[0];
    else if (list.length) {
      const options = list.slice(0, 5).map((m) => `${m.user.username} (ID ${m.id})`).join(', ');
      throw new UserError(list.length === 1
        ? `Did you mean ${options}? Type their full Discord username or their user ID.`
        : `More than one person matches "${query}": ${options}. Type their full Discord username or their user ID.`);
    } else {
      throw new UserError(`I couldn't find "${query}" in your Discord server. Check the username, or use their user ID (right-click them > Copy User ID).`);
    }
  }
  if (member.user.bot) throw new UserError("That's a bot, not a person.");
  return member;
}

/** The DM with the setup link. Returns true if it was delivered. */
async function sendInviteDm(member, { link, groupName, invitedBy, expires, verifiedAs, serverName }) {
  const steps = [];
  if (!verifiedAs) steps.push(`**Verify your Roblox account first.** In **${serverName || 'the Discord server'}**, type \`/verify\` followed by your Roblox username and follow the steps. You can't make your account until you've done this.`);
  steps.push('Open your setup link below.', 'Choose a username and a password (10 or more characters).', "Click **Create my account**. You're logged in straight away.", 'Next time, open the staff panel and log in with that username and password.');
  const e = new EmbedBuilder()
    .setColor(COLORS.info)
    .setTitle(`You've been invited to the ${groupName} staff panel`)
    .setDescription(`**${invitedBy}** has invited you to the staff panel, where staff manage the group, the games and the Discord server.${verifiedAs ? `\nYour Discord account is verified as Roblox user **${verifiedAs}**.` : ''}`)
    .addFields(
      { name: 'How to set up your account', value: steps.map((t, i) => `${i + 1}. ${t}`).join('\n') },
      { name: 'Your setup link', value: link },
      { name: 'Staff panel address (for logging in later)', value: link.split('/#')[0] },
      { name: 'Keep it private', value: `The link works once and runs out <t:${Math.floor(expires / 1000)}:R>. Don't share it: whoever opens it first gets your account.` },
    );
  try {
    await member.send({ embeds: [e], allowedMentions: { parse: [] } });
    return true;
  } catch {
    return false;
  }
}

/** A username suggestion from a Discord name: letters, numbers, dots, dashes, underscores. */
function suggestUsername(name) {
  const clean = String(name || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 20);
  return clean.length >= 3 ? clean : '';
}

module.exports = { InviteStore, findDiscordMember, sendInviteDm, suggestUsername, INVITE_MS };
