'use strict';

/**
 * Staff logins for the web dashboard.
 *
 * The owner logs in with DASHBOARD_USERNAME + DASHBOARD_PASSWORD from settings.txt.
 * Everyone else gets an account the owner (or another admin) makes on the dashboard.
 * Passwords are never saved: only a salted scrypt hash, in data/dashboard-users.json.
 *
 * Each account has its own list of permissions (PERMISSIONS below), which an
 * account with the "accounts" permission can change on the dashboard, and can
 * be switched off (can't log in) without deleting it. The owner always has
 * every permission.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { UserError } = require('./errors');

// What each permission allows, in the order shown on the dashboard.
const PERMISSIONS = [
  { key: 'ranks', label: 'Promote, demote and set ranks (also Quiz Centre promotions, leave and staff applications)', actions: ['promote', 'demote', 'setrank', 'quizpromote', 'quizclearranked', 'loadecide', 'loaend', 'appdecide'] },
  { key: 'groupkick', label: 'Kick from the group', actions: ['groupkick'] },
  { key: 'groupban', label: 'Ban, temp ban and unban from the group', actions: ['groupban', 'grouptempban', 'groupunban'] },
  { key: 'joinrequests', label: 'Accept and decline join requests', actions: ['acceptjoin', 'declinejoin'] },
  { key: 'bulk', label: 'Bulk actions (rank many players, accept or decline every join request)', actions: ['bulkrank', 'acceptalljoin', 'declinealljoin', 'bulkban', 'bulkunban'] },
  { key: 'gamekick', label: 'Kick and warn in game', actions: ['gamekick', 'gamewarn'] },
  { key: 'gameban', label: 'Ban and unban from the game', actions: ['gameban', 'gameunban'] },
  { key: 'strikes', label: 'Give and clear strikes, save and remove notes, use the watchlist', actions: ['strike', 'clearstrikes', 'note', 'removenote', 'watch', 'unwatch'] },
  { key: 'dm', label: 'Send Discord DMs to players', actions: ['dm'] },
  { key: 'announce', label: 'Announcements (game, group shout, Discord) and saved messages', actions: ['gameannounce', 'shout', 'discordannounce', 'discordpost', 'savetemplate', 'deletetemplate'] },
  { key: 'host', label: 'Host, book, claim and conclude shifts and training sessions (announced in the game and Discord)', actions: ['hostsession', 'endsession', 'schedulesession', 'cancelsession', 'claimslot', 'unclaimslot', 'removeclaim', 'stoprepeat'] },
  { key: 'discordtools', label: 'Discord channel tools (lock, unlock, slowmode), linked accounts and closing tickets', actions: ['lockchannel', 'unlockchannel', 'slowmode', 'unlink', 'ticketclose'] },
  { key: 'discordmod', label: 'Discord bans, kicks, timeouts and warnings (the Discord commands, when they follow these tick-boxes)', actions: [] },
  { key: 'lists', label: 'See lists (bans, join requests, audit log, activity)', actions: [] },
  { key: 'moderators', label: 'Add and remove in-game moderators', actions: ['addmod', 'removemod', 'resyncmods'] },
  { key: 'quiz', label: 'Quiz Centre: blacklist players and let them retake the quiz', actions: ['quizblacklist', 'quizunblacklist', 'quizresync', 'quizretake'] },
  { key: 'shutdown', label: 'Restart all game servers', actions: ['gameshutdown'] },
  { key: 'accounts', label: 'Manage staff accounts and their access, and the add-ons', actions: ['addonrun'] },
];
const ALL = PERMISSIONS.map((p) => p.key);
const PRESETS = {
  full: ALL,
  moderator: ALL.filter((k) => !['moderators', 'shutdown', 'accounts', 'bulk'].includes(k)),
  helper: ['ranks', 'joinrequests', 'gamekick', 'strikes', 'lists', 'host'],
};
const ACTION_PERMISSION = Object.fromEntries(PERMISSIONS.flatMap((p) => p.actions.map((a) => [a, p.key])));

function cleanPerms(list) {
  if (!Array.isArray(list)) throw new UserError('Pick the permissions.');
  return ALL.filter((k) => list.includes(k));
}

// Accounts saved before permissions existed had a role instead.
function permsOf(u) {
  if (Array.isArray(u.perms)) return cleanPerms(u.perms);
  return u.role === 'admin' ? [...PRESETS.full] : [...PRESETS.moderator];
}
const NAME_RULE = /^[A-Za-z0-9_.-]{3,20}$/;
const LOCK_AFTER = 5; // wrong passwords (or two-step codes) in a row before a staff account is locked
const TEMP_DAYS = 7; // a temporary password stops working after this many days

/** A random temporary password that's easy to type, e.g. cafe-7Kq2-mP9x (no 0/O or 1/l/I). */
function makeTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const part = () => Array.from(crypto.randomBytes(4), (b) => chars[b % chars.length]).join('');
  return `cafe-${part()}-${part()}`;
}
const MIN_PASSWORD = 10;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

// Only Roblox accounts the person proved they own count (code in their Roblox profile,
// or their Discord /verify link). Older saved ones without proof are ignored.
const proven = (r) => (r && r.verified ? { id: r.id, name: r.name } : null);
const unproven = (r) => (r && !r.verified ? r.name : null);

class DashboardUsers {
  constructor(file, { ownerName, ownerPassword }) {
    this.file = file;
    this.ownerName = ownerName;
    this.ownerHash = crypto.createHash('sha256').update(String(ownerPassword)).digest();
    this.users = Object.create(null); // v52.1: so a name like "constructor" is just a name
    this.ownerRoblox = null; // { id, name } the owner picked, shown on announcements
    const saved = require('./jsonFile').readRecord(file, 'no staff accounts');
    if (saved.users && typeof saved.users === 'object' && !Array.isArray(saved.users)) {
      // v50.1: skip any account that isn't a proper record (so one damaged entry can't break the page)
      for (const [k, u] of Object.entries(saved.users)) if (u && typeof u === 'object' && !Array.isArray(u)) this.users[k] = typeof u.name === 'string' ? u : { ...u, name: k };
    } else if (saved.users) require('./jsonFile').keepDamaged(file, 'the staff accounts list was damaged');
    if (saved.ownerRoblox && typeof saved.ownerRoblox === 'object') this.ownerRoblox = saved.ownerRoblox;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = require('./jsonFile').tempFor(this.file);
    fs.writeFileSync(temp, JSON.stringify({ users: this.users, ownerRoblox: this.ownerRoblox }, null, 2), { mode: 0o600 });
    fs.renameSync(temp, this.file);
  }

  isOwner(name) {
    return String(name).toLowerCase() === this.ownerName.toLowerCase();
  }

  /** { name, perms, enabled, owner } for a username, or null if the account is gone. */
  get(name) {
    if (this.isOwner(name)) return { name: this.ownerName, perms: [...ALL], enabled: true, owner: true, roblox: proven(this.ownerRoblox), robloxUnverified: unproven(this.ownerRoblox) };
    const u = this.users[String(name).toLowerCase()];
    if (!u) return null;
    const timeUp = Boolean(u.disableAt && Date.now() >= u.disableAt); // switched off even if the bot was off at that moment
    return { name: u.name, perms: u.viewOnly ? [...ALL] : permsOf(u), viewOnly: u.viewOnly === true, enabled: u.disabled !== true && !timeUp, disableAt: u.disabled || timeUp ? null : u.disableAt || null, owner: false, roblox: proven(u.roblox), robloxUnverified: unproven(u.roblox), discordId: u.discordId || null, mustChange: Boolean(u.mustChange), tempUntil: u.mustChange ? u.tempUntil || null : null, require2fa: u.require2fa === true, locked: Boolean(u.locked), lockedAt: u.locked ? u.locked.at || null : null, failedLogins: u.failedLogins || 0, menu: Array.isArray(u.menu) ? [...u.menu] : null, welcome: u.welcome === true };
  }

  /** Locked after LOCK_AFTER wrong passwords in a row. Only the owner can unlock it. Never the owner account. */
  isLocked(name) {
    const u = this.users[String(name || '').toLowerCase()];
    return Boolean(u && u.locked);
  }

  /**
   * Counts a wrong password (or two-step code) for a staff account.
   * Returns { locked, justLocked, left } (left = tries before it locks). Owner and unknown names: null.
   */
  wrongPassword(name, now = Date.now(), why = 'wrong passwords') {
    const key = String(name || '').trim().toLowerCase();
    if (!key || this.isOwner(key)) return null;
    const u = this.users[key];
    if (!u) return null;
    if (u.locked) return { locked: true, justLocked: false, left: 0 };
    u.failedLogins = (u.failedLogins || 0) + 1;
    let justLocked = false;
    if (u.failedLogins >= LOCK_AFTER) {
      u.locked = { at: now, why: `${LOCK_AFTER} ${why} in a row` };
      justLocked = true;
    }
    this.save();
    return { locked: Boolean(u.locked), justLocked, left: Math.max(0, LOCK_AFTER - u.failedLogins) };
  }

  /** A correct login: start counting wrong passwords from zero again. */
  clearFailed(name) {
    const u = this.users[String(name || '').toLowerCase()];
    if (u && u.failedLogins) {
      delete u.failedLogins;
      this.save();
    }
  }

  /** The owner unlocks a locked account. Returns the account. */
  unlock(name) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError("The owner account can't be locked.");
    const u = this.users[key];
    if (!u) throw new UserError('There is no account with that name.');
    if (!u.locked) throw new UserError(`${u.name} isn't locked.`);
    delete u.locked;
    delete u.failedLogins;
    this.save();
    return this.get(key);
  }

  /** Locked accounts, for the owner's notifications. */
  lockedNames() {
    return Object.values(this.users).filter((u) => u.locked).map((u) => u.name);
  }

  /** Checks a login. Returns the account or null. Takes about the same time either way. */
  check(name, password) {
    const key = String(name || '').trim().toLowerCase();
    const given = String(password || '');
    if (key && key === this.ownerName.toLowerCase()) {
      const ok = crypto.timingSafeEqual(crypto.createHash('sha256').update(given).digest(), this.ownerHash);
      return ok ? this.get(key) : null;
    }
    const u = this.users[key];
    const { hash } = hashPassword(given, u ? u.salt : 'no-such-user-salt');
    if (!u) return null;
    const ok = crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(u.hash, 'hex'));
    return ok ? this.get(key) : null;
  }

  list() {
    const staff = Object.values(this.users)
      .map((u) => ({ ...this.get(u.name), createdBy: u.createdBy || '', created: u.created || null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [{ ...this.get(this.ownerName), createdBy: 'settings.txt', created: null }, ...staff];
  }

  static checkPassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new UserError(`Passwords must be at least ${MIN_PASSWORD} characters.`);
    if (password.length > 200) throw new UserError('That password is too long.');
  }

  /** Sets (or clears, with null) the Roblox account shown as "Posted by". Only call it once they've proved they own it. */
  setRoblox(name, roblox) {
    const value = roblox ? { id: String(roblox.id), name: String(roblox.name), verified: true } : null;
    if (this.isOwner(name)) {
      this.ownerRoblox = value;
    } else {
      const u = this.users[String(name || '').toLowerCase()];
      if (!u) throw new UserError('There is no account with that name.');
      if (value) u.roblox = value;
      else delete u.roblox;
    }
    this.save();
    return value;
  }

  /** Marks saved Roblox accounts as proven when they match the person's Discord /verify link. */
  trustDiscordLinks(links) {
    let changed = false;
    for (const u of Object.values(this.users)) {
      if (!u.roblox || u.roblox.verified || !u.discordId) continue;
      const link = links.get(u.discordId);
      if (link && String(link.robloxId) === String(u.roblox.id)) {
        u.roblox.verified = true;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  /** Another account already using this Roblox account (proven), or null. */
  findByRoblox(robloxId, except = '') {
    const all = [{ name: this.ownerName, roblox: this.ownerRoblox }, ...Object.values(this.users)];
    const hit = all.find((u) => u.roblox && u.roblox.verified && String(u.roblox.id) === String(robloxId) && u.name.toLowerCase() !== String(except).toLowerCase());
    return hit ? hit.name : null;
  }

  /** The account linked to a Discord user (made from a Discord invite), or null. */
  /** v48: the short menu the owner/admin picked for this account (page names), or null for the full menu. */
  setMenu(name, pages) {
    const u = this.users[String(name || '').toLowerCase()];
    if (!u) throw new UserError('There is no account with that name.');
    if (pages === null) delete u.menu;
    else {
      if (!Array.isArray(pages)) throw new UserError('Pick the pages.');
      const clean = [...new Set(pages.map((x) => String(x)).filter((x) => /^[a-z]{2,20}$/.test(x)))].slice(0, 60);
      if (!clean.length) throw new UserError('Tick at least one page for their short menu, or switch the short menu off.');
      u.menu = clean;
    }
    this.save();
    return this.get(u.name);
  }

  /** v48: show (or stop showing) the "Make it yours" welcome setup on their next login. */
  setWelcome(name, on) {
    const u = this.users[String(name || '').toLowerCase()];
    if (!u) return null;
    if (on) u.welcome = true;
    else delete u.welcome;
    this.save();
    return this.get(u.name);
  }

  /** v48: every staff account sees the welcome setup once more. Returns how many. */
  welcomeEveryone() {
    let n = 0;
    for (const u of Object.values(this.users)) {
      u.welcome = true;
      n += 1;
    }
    this.save();
    return n;
  }

  /** v48: link (or unlink, with null) the account's Discord user. One account per Discord user. */
  setDiscord(name, discordId) {
    const u = this.users[String(name || '').toLowerCase()];
    if (!u) throw new UserError(this.isOwner(name) ? "The owner's Discord account isn't needed: the owner can always use everything." : 'There is no account with that name.');
    if (discordId) {
      const other = Object.values(this.users).find((x) => x !== u && x.discordId && String(x.discordId) === String(discordId));
      if (other) throw new UserError(`That Discord account is already linked to ${other.name}.`);
      u.discordId = String(discordId);
    } else {
      delete u.discordId;
    }
    this.save();
    return this.get(u.name);
  }

  findByDiscord(discordId) {
    const u = Object.values(this.users).find((x) => x.discordId && String(x.discordId) === String(discordId));
    return u ? this.get(u.name) : null;
  }

  add(name, password, perms, createdBy, roblox = null, discordId = null, { temporary = false, require2fa = false, viewOnly = false } = {}) {
    name = String(name || '').trim();
    if (!NAME_RULE.test(name)) throw new UserError('Usernames are 3 to 20 letters, numbers, dots, dashes or underscores (no spaces).');
    perms = cleanPerms(perms);
    const key = name.toLowerCase();
    if (this.isOwner(key) || this.users[key]) throw new UserError(`There is already an account called ${name}.`);
    if (!temporary) DashboardUsers.checkPassword(password);
    this.users[key] = { name, perms, ...hashPassword(password), created: Date.now(), createdBy };
    if (temporary) Object.assign(this.users[key], { mustChange: true, tempUntil: Date.now() + TEMP_DAYS * 86_400_000 });
    if (require2fa) this.users[key].require2fa = true;
    if (viewOnly) this.users[key].viewOnly = true;
    if (roblox) this.users[key].roblox = { id: String(roblox.id), name: String(roblox.name), verified: true }; // from their /verify link
    if (discordId) this.users[key].discordId = String(discordId);
    this.users[key].welcome = true; // v48: "Make it yours" on their first login
    this.save();
    return this.get(key);
  }

  remove(name) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError('The owner account comes from settings.txt and cannot be removed here.');
    if (!this.users[key]) throw new UserError('There is no account with that name.');
    const { name: shown } = this.users[key];
    delete this.users[key];
    this.save();
    return shown;
  }

  setPassword(name, password) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError('The owner password is DASHBOARD_PASSWORD in settings.txt. Change it there and restart the bot.');
    const u = this.users[key];
    if (!u) throw new UserError('There is no account with that name.');
    DashboardUsers.checkPassword(password);
    Object.assign(u, hashPassword(password));
    delete u.mustChange;
    delete u.tempUntil;
    this.save();
    return u.name;
  }

  /** Gives an account a new random temporary password they must change when they log in. Returns it (shown once). */
  setTemporary(name, now = Date.now()) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError('The owner password is DASHBOARD_PASSWORD in settings.txt.');
    const u = this.users[key];
    if (!u) throw new UserError('There is no account with that name.');
    const password = makeTempPassword();
    Object.assign(u, hashPassword(password), { mustChange: true, tempUntil: now + TEMP_DAYS * 86_400_000 });
    this.save();
    return { name: u.name, password, until: u.tempUntil };
  }

  /** Has this account's temporary password run out? */
  tempExpired(name, now = Date.now()) {
    const u = this.users[String(name || '').toLowerCase()];
    return Boolean(u && u.mustChange && u.tempUntil && now > u.tempUntil);
  }

  /**
   * Changes what an account can do, and whether it can log in at all.
   * disableAt: a time (ms) to switch the account off automatically, null to clear it, undefined to leave it.
   */
  /** View-only accounts can open every page but can't change anything. */
  setViewOnly(name, on) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError("The owner account can't be view-only.");
    const u = this.users[key];
    if (!u) throw new UserError('There is no account with that name.');
    if (on) u.viewOnly = true;
    else delete u.viewOnly;
    this.save();
    return this.get(key);
  }

  /** Must this account use two-step login (an authenticator app)? */
  setRequire2fa(name, on) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError('The owner account is set up in settings.txt. Turn on two-step login for it in My account.');
    const u = this.users[key];
    if (!u) throw new UserError('There is no account with that name.');
    if (on) u.require2fa = true;
    else delete u.require2fa;
    this.save();
    return this.get(key);
  }

  setAccess(name, perms, enabled, disableAt, now = Date.now()) {
    const key = String(name || '').toLowerCase();
    if (this.isOwner(key)) throw new UserError("The owner always has full access and can't be changed.");
    const u = this.users[key];
    if (!u) throw new UserError('There is no account with that name.');
    u.perms = cleanPerms(perms);
    delete u.role;
    if (disableAt !== undefined && disableAt !== null && enabled !== false) {
      const at = Number(disableAt);
      if (!Number.isFinite(at) || at < now + 60_000) throw new UserError('Pick a date and time at least a minute from now.');
      if (at > now + 3 * 365 * 86_400_000) throw new UserError('Pick a date within the next 3 years.');
    }
    if (enabled === false) {
      u.disabled = true;
      delete u.disableAt;
    } else {
      delete u.disabled;
      if (disableAt === null) delete u.disableAt;
      else if (disableAt !== undefined) u.disableAt = Math.round(Number(disableAt));
      else if (u.disableAt && u.disableAt <= now) delete u.disableAt; // switching an expired account back on clears its old time
    }
    this.save();
    return this.get(key);
  }

  /** Switches off accounts whose time is up. Returns their names. */
  disableExpired(now = Date.now()) {
    const done = [];
    for (const u of Object.values(this.users)) {
      if (!u.disableAt || u.disabled || now < u.disableAt) continue;
      u.disabled = true;
      u.disabledAt = u.disableAt;
      delete u.disableAt;
      done.push(u.name);
    }
    if (done.length) this.save();
    return done;
  }
}

module.exports = {
  makeTempPassword,
  TEMP_DAYS, DashboardUsers, PERMISSIONS, PRESETS, ACTION_PERMISSION, MIN_PASSWORD, LOCK_AFTER };
