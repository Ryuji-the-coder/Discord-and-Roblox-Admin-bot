'use strict';

/**
 * More than one Discord server (e.g. a main server and an HR server).
 *
 * The main server comes from DISCORD_SERVER_ID in settings.txt. Admins switch on
 * extra servers on the dashboard (Add-ons page, "Discord servers"). Each extra
 * server has its own mod roles, log and announcement channels, and its own add-on
 * settings. Roblox things (group, games, points, shifts) are shared.
 *
 * scopeCtx(ctx, guildId) gives a copy of ctx whose config and add-ons are that
 * server's, so commands and add-ons work unchanged in every server.
 */

const path = require('node:path');
const { DATA_DIR } = require('./listStore');
const { readJson, writeJson } = require('./jsonFile');
const { UserError } = require('./errors');

const ID = /^\d{15,25}$/;

class ServerStore {
  constructor(file = path.join(DATA_DIR, 'servers.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.data = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  save() {
    writeJson(this.file, this.data);
  }

  /** Extra servers that are switched on: [id]. */
  enabledIds() {
    return Object.entries(this.data).filter(([, s]) => s && s.enabled).map(([id]) => id);
  }

  isEnabled(id) {
    return Boolean(this.data[String(id)] && this.data[String(id)].enabled);
  }

  get(id) {
    const s = this.data[String(id)] || {};
    return {
      enabled: Boolean(s.enabled),
      name: s.name || '',
      modRoleIds: Array.isArray(s.modRoleIds) ? s.modRoleIds : [],
      rankingRoleIds: Array.isArray(s.rankingRoleIds) ? s.rankingRoleIds : [],
      hostRoleIds: Array.isArray(s.hostRoleIds) ? s.hostRoleIds : [],
      logChannelId: s.logChannelId || '',
      announcementChannelId: s.announcementChannelId || '',
      sessionReminderChannelId: s.sessionReminderChannelId || '',
      shiftPingRoleId: s.shiftPingRoleId || '',
      trainingPingRoleId: s.trainingPingRoleId || '',
      copyAllLogs: s.copyAllLogs === true,
    };
  }

  /** Has the main server been changed on the dashboard (instead of settings.txt)? */
  hasMain(mainServerId) {
    return Boolean(this.data[String(mainServerId)] && this.data[String(mainServerId)].main);
  }

  /** Back to settings.txt for the main server. */
  resetMain(mainServerId) {
    delete this.data[String(mainServerId)];
    this.save();
  }

  setEnabled(id, enabled, name = '') {
    id = String(id);
    if (!ID.test(id)) throw new UserError('Pick a server.');
    this.data[id] = { ...this.get(id), enabled: Boolean(enabled), name: String(name || this.get(id).name).slice(0, 100) };
    this.save();
    return this.get(id);
  }

  /** Changes an extra server's roles and channels. */
  update(id, patch, { main = false } = {}) {
    id = String(id);
    if (main && !this.data[id]) this.data[id] = { main: true };
    if (!this.data[id]) throw new UserError('Switch that server on first.');
    const next = this.get(id);
    const ids = (list, label) => {
      const out = (Array.isArray(list) ? list : []).map(String).filter(Boolean);
      if (out.some((x) => !ID.test(x))) throw new UserError(`${label}: pick roles from the list.`);
      return [...new Set(out)].slice(0, 25);
    };
    const one = (v, label) => {
      const x = String(v || '').trim();
      if (x && !ID.test(x)) throw new UserError(`${label}: pick one from the list.`);
      return x;
    };
    if ('modRoleIds' in patch) next.modRoleIds = ids(patch.modRoleIds, 'Moderator roles');
    if ('rankingRoleIds' in patch) next.rankingRoleIds = ids(patch.rankingRoleIds, 'Ranking roles');
    if ('hostRoleIds' in patch) next.hostRoleIds = ids(patch.hostRoleIds, 'Host roles');
    if ('logChannelId' in patch) next.logChannelId = one(patch.logChannelId, 'Log channel');
    if ('announcementChannelId' in patch) next.announcementChannelId = one(patch.announcementChannelId, 'Announcement channel');
    if ('copyAllLogs' in patch) next.copyAllLogs = patch.copyAllLogs === true;
    if (main) {
      if ('sessionReminderChannelId' in patch) next.sessionReminderChannelId = one(patch.sessionReminderChannelId, 'Session reminder channel');
      if ('shiftPingRoleId' in patch) next.shiftPingRoleId = one(patch.shiftPingRoleId, 'Shift ping role');
      if ('trainingPingRoleId' in patch) next.trainingPingRoleId = one(patch.trainingPingRoleId, 'Training ping role');
    }
    this.data[id] = { ...this.data[id], ...next };
    this.save();
    return this.get(id);
  }
}

const rootOf = (ctx) => (ctx && ctx.rootCtx) || ctx;
const mainId = (ctx) => String(rootOf(ctx).config.serverId);

/** Is this one of our servers (the main one, or an extra one that's switched on)? */
function isOurServer(ctx, guildId) {
  if (!guildId) return false;
  const root = rootOf(ctx);
  return String(guildId) === mainId(root) || Boolean(root.servers && root.servers.isEnabled(guildId));
}

// Main-server settings that can be changed on the dashboard, and their names in config.
const MAIN_FIELDS = {
  modRoleIds: 'groupModRoleIds',
  rankingRoleIds: 'rankingRoleIds',
  hostRoleIds: 'hostRoleIds',
  logChannelId: 'logChannelId',
  announcementChannelId: 'announcementChannelId',
  sessionReminderChannelId: 'sessionReminderChannelId',
  shiftPingRoleId: 'shiftPingRoleId',
  trainingPingRoleId: 'trainingPingRoleId',
};

/**
 * Puts the main server's dashboard settings into ctx.config (or settings.txt's values back,
 * if they were reset). Call at start-up and after a change.
 */
function applyMainSettings(ctx) {
  const root = rootOf(ctx);
  if (!root.servers) return;
  if (!root.configFromFile) root.configFromFile = Object.fromEntries(Object.values(MAIN_FIELDS).map((k) => [k, Array.isArray(root.config[k]) ? [...root.config[k]] : root.config[k] || '']));
  const id = mainId(root);
  if (!root.servers.hasMain(id)) {
    Object.assign(root.config, root.configFromFile);
    return;
  }
  const s = root.servers.get(id);
  for (const [key, configKey] of Object.entries(MAIN_FIELDS)) root.config[configKey] = Array.isArray(s[key]) ? [...s[key]] : s[key];
}

/** The main server's current roles and channels, in dashboard names. */
function mainSettings(ctx) {
  const c = rootOf(ctx).config;
  return Object.fromEntries(Object.entries(MAIN_FIELDS).map(([key, configKey]) => [key, Array.isArray(c[configKey]) ? [...c[configKey]] : c[configKey] || '']));
}

/** All our server IDs, main first. */
function ourServerIds(ctx) {
  const root = rootOf(ctx);
  return [mainId(root), ...(root.servers ? root.servers.enabledIds().filter((id) => id !== mainId(root)) : [])];
}

/** settings.txt's config, with the server-specific parts swapped for an extra server. */
function configFor(ctx, guildId) {
  const root = rootOf(ctx);
  if (!guildId || String(guildId) === mainId(root) || !root.servers) return root.config;
  const s = root.servers.get(guildId);
  return {
    ...root.config,
    serverId: String(guildId),
    groupModRoleIds: s.modRoleIds,
    rankingRoleIds: s.rankingRoleIds,
    hostRoleIds: s.hostRoleIds,
    logChannelId: s.logChannelId || root.config.logChannelId, // falls back to the main log channel
    announcementChannelId: s.announcementChannelId,
  };
}

/** The add-on settings for a server. */
function addonsFor(ctx, guildId) {
  const root = rootOf(ctx);
  if (!guildId || String(guildId) === mainId(root)) return root.addons;
  if (!root.addonStores) root.addonStores = new Map();
  const id = String(guildId);
  if (!root.addonStores.has(id)) {
    const { ServerAddonStore } = require('./addons/registry');
    const { DATA_DIR: dir } = require('./listStore');
    const file = root.addons && root.addons.file ? path.join(path.dirname(root.addons.file), `addons-${id}.json`) : path.join(dir, `addons-${id}.json`);
    root.addonStores.set(id, new ServerAddonStore(file, root.addons));
  }
  return root.addonStores.get(id);
}

/** ctx for one server: same stores, that server's config and add-ons. */
function scopeCtx(ctx, guildId) {
  const root = rootOf(ctx);
  if (!guildId || String(guildId) === mainId(root)) return root;
  const scoped = Object.create(root);
  scoped.rootCtx = root;
  scoped.config = configFor(root, guildId);
  scoped.addons = addonsFor(root, guildId);
  scoped.guildId = String(guildId);
  return scoped;
}

module.exports = { ServerStore, isOurServer, ourServerIds, configFor, addonsFor, scopeCtx, rootOf, mainId, applyMainSettings, mainSettings, MAIN_FIELDS };
