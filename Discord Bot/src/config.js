'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SETTINGS_PATH = path.join(__dirname, '..', 'settings.txt');
const DISCORD_ID = /^\d{15,22}$/;

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Reads NAME=value lines. Lines starting with # are comments. */
function parseSettings(text) {
  const out = {};
  for (const rawLine of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line
      .slice(eq + 1)
      .trim()
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .trim();
    out[key] = value;
  }
  return out;
}

function parseIdList(raw, name, problems) {
  if (!raw) return [];
  const ids = raw.split(/[\s,]+/).filter(Boolean);
  const bad = ids.filter((id) => !DISCORD_ID.test(id));
  if (bad.length) {
    problems.push(`${name}: "${bad.join(', ')}" is not a Discord ID (IDs are long numbers, e.g. 123456789012345678).`);
  }
  return ids.filter((id) => DISCORD_ID.test(id));
}

function cleanCookie(raw) {
  return (raw || '')
    .trim()
    .replace(/^\.ROBLOSECURITY\s*=\s*/i, '')
    .replace(/;+\s*$/, '');
}

function loadConfig(settingsPath = SETTINGS_PATH) {
  let text;
  try {
    text = fs.readFileSync(settingsPath, 'utf8');
  } catch {
    throw new ConfigError(`Can't find settings.txt. It should be here: ${settingsPath}`);
  }
  if (text.trimStart().startsWith('{\\rtf')) {
    throw new ConfigError(
      'settings.txt was saved as Rich Text. Open it in TextEdit, choose Format > Make Plain Text, then save it again.',
    );
  }

  const s = parseSettings(text);
  const problems = [];
  const warnings = [];

  const token = s.DISCORD_TOKEN || '';
  if (!token) problems.push('DISCORD_TOKEN is empty (START-HERE.md, Step 2).');

  const serverId = s.DISCORD_SERVER_ID || '';
  if (!serverId) problems.push('DISCORD_SERVER_ID is empty (START-HERE.md, Step 2).');
  else if (!DISCORD_ID.test(serverId)) problems.push('DISCORD_SERVER_ID should be a long number (right-click your server > Copy Server ID).');
  // EXTRA_SERVER_IDS (v45): other Discord servers the bot also works in, e.g. a staff or HR server.
  const extraServerIds = [];
  for (const part of String(s.EXTRA_SERVER_IDS || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    if (!DISCORD_ID.test(part)) problems.push(`EXTRA_SERVER_IDS: "${part}" is not a server ID (right-click the server > Copy Server ID). Separate several with commas.`);
    else if (part !== serverId && !extraServerIds.includes(part)) extraServerIds.push(part);
  }

  const cookie = cleanCookie(s.ROBLOX_COOKIE);
  if (!cookie) problems.push('ROBLOX_COOKIE is empty (START-HERE.md, Step 3).');
  else if (!cookie.startsWith('_|WARNING')) {
    warnings.push('ROBLOX_COOKIE does not start with "_|WARNING:". Make sure you copied the whole value.');
  }

  const groupId = s.ROBLOX_GROUP_ID || '';
  if (!/^\d+$/.test(groupId)) problems.push('ROBLOX_GROUP_ID should be a number (the number in your group\'s web address).');

  const botAccountUserId = s.BOT_ACCOUNT_USER_ID || '';
  if (botAccountUserId && !/^\d+$/.test(botAccountUserId)) problems.push('BOT_ACCOUNT_USER_ID should be a number, or empty.');

  const rankingRoleIds = parseIdList(s.RANKING_ROLE_IDS, 'RANKING_ROLE_IDS', problems);
  const groupModRoleIds = parseIdList(s.GROUP_MOD_ROLE_IDS, 'GROUP_MOD_ROLE_IDS', problems);

  const logChannelId = s.LOG_CHANNEL_ID || '';
  if (logChannelId && !DISCORD_ID.test(logChannelId)) problems.push('LOG_CHANNEL_ID should be a long number (right-click the channel > Copy Channel ID), or empty.');

  const announcementChannelId = s.ANNOUNCEMENT_CHANNEL_ID || '';
  // Optional: a staff channel where claimed staff are pinged 20 minutes before their session (they also get a DM).
  const sessionReminderChannelId = (s.SESSION_REMINDER_CHANNEL_ID || '').trim();
  if (sessionReminderChannelId && !DISCORD_ID.test(sessionReminderChannelId)) {
    problems.push('SESSION_REMINDER_CHANNEL_ID should be a long number (right-click the channel > Copy Channel ID), or empty.');
  }
  if (announcementChannelId && !DISCORD_ID.test(announcementChannelId)) {
    problems.push('ANNOUNCEMENT_CHANNEL_ID should be a long number (right-click the channel > Copy Channel ID), or empty.');
  }

  // Hosting shifts and training sessions (/host and the dashboard).
  const hostRoleIds = parseIdList(s.HOST_ROLE_IDS, 'HOST_ROLE_IDS', problems);
  const pingId = (key) => {
    const v = (s[key] || '').trim();
    if (v && !DISCORD_ID.test(v)) {
      problems.push(`${key} should be a Discord role ID (Server Settings > Roles > right-click the role > Copy Role ID), or empty.`);
      return '';
    }
    return v;
  };
  const shiftPingRoleId = pingId('SHIFT_PING_ROLE_ID');
  const trainingPingRoleId = pingId('TRAINING_PING_ROLE_ID');
  const trainingUniverseId = (s.TRAINING_UNIVERSE_ID || '').trim();
  if (trainingUniverseId && !/^\d+$/.test(trainingUniverseId)) problems.push('TRAINING_UNIVERSE_ID should be a number (your training game\'s Universe ID), or empty.');
  // The Quiz Centre game (optional: the dashboard finds a game with "Quiz" in its name by itself).
  const quizUniverseId = (s.QUIZ_UNIVERSE_ID || '').trim();
  if (quizUniverseId && !/^\d+$/.test(quizUniverseId)) problems.push('QUIZ_UNIVERSE_ID should be a number (your Quiz Centre\'s Universe ID), or empty.');

  // Exact rank numbers that are off-limits, e.g. "200, 254, 255".
  const protectedRanks = [];
  const rawProtected = s.PROTECTED_RANKS || s.PROTECTED_RANK || '';
  for (const part of rawProtected.split(/[\s,]+/).filter(Boolean)) {
    const n = Number(part);
    if (!/^\d+$/.test(part) || n < 1 || n > 255) {
      problems.push(`PROTECTED_RANKS: "${part}" is not a rank number. Use whole numbers from 1 to 255, separated by commas, or leave it empty.`);
    } else if (!protectedRanks.includes(n)) {
      protectedRanks.push(n);
    }
  }
  protectedRanks.sort((a, b) => a - b);

  // Game moderation (optional): Open Cloud API key + the experience's universe ID.
  const apiKey = (s.ROBLOX_API_KEY || '').trim();
  const universeId = (s.ROBLOX_UNIVERSE_ID || '').trim();
  if (universeId && !/^\d+$/.test(universeId)) {
    problems.push('ROBLOX_UNIVERSE_ID should be a number (Creator Hub > your experience > ... > Copy Universe ID), or empty.');
  } else if (universeId && universeId === groupId) {
    problems.push('ROBLOX_UNIVERSE_ID is the same number as your group ID. It needs the experience\'s Universe ID instead (Creator Hub > your experience > ... > Copy Universe ID).');
  }
  // Every game that should receive the moderator list (/addmoderator). Always includes ROBLOX_UNIVERSE_ID.
  const gameUniverseIds = [];
  for (const part of [universeId, ...(s.ROBLOX_GAME_UNIVERSE_IDS || '').split(/[\s,]+/)].filter(Boolean)) {
    if (!/^\d+$/.test(part)) problems.push(`ROBLOX_GAME_UNIVERSE_IDS: "${part}" is not a Universe ID (a number). Separate several with commas.`);
    else if (!gameUniverseIds.includes(part)) gameUniverseIds.push(part);
  }

  // Web dashboard (optional): off unless a password is set.
  const dashboardPassword = (s.DASHBOARD_PASSWORD || '').trim();
  if (dashboardPassword && dashboardPassword.length < 8) problems.push('DASHBOARD_PASSWORD must be at least 8 characters (or empty to switch the dashboard off).');
  // The owner's dashboard login: DASHBOARD_USERNAME + DASHBOARD_PASSWORD.
  const dashboardUsername = (s.DASHBOARD_USERNAME || '').trim() || 'admin';
  if (!/^[A-Za-z0-9_.-]{3,20}$/.test(dashboardUsername)) problems.push('DASHBOARD_USERNAME should be 3 to 20 letters, numbers, dots, dashes or underscores (no spaces).');
  let dashboardPort = 3000;
  if (s.DASHBOARD_PORT) {
    dashboardPort = Number(s.DASHBOARD_PORT);
    if (!Number.isInteger(dashboardPort) || dashboardPort < 1024 || dashboardPort > 65535) problems.push('DASHBOARD_PORT should be a number from 1024 to 65535, or empty for 3000.');
  }
  // DASHBOARD_ON_NETWORK=yes lets phones and other devices on your Wi-Fi
  // (or your Tailscale network) open the dashboard. Default: this computer only.
  const onNetwork = String(s.DASHBOARD_ON_NETWORK || '').trim().toLowerCase();
  if (onNetwork && !['yes', 'no', 'true', 'false'].includes(onNetwork)) problems.push('DASHBOARD_ON_NETWORK should be yes or no.');
  const dashboardOnNetwork = onNetwork === 'yes' || onNetwork === 'true';
  // DASHBOARD_URL: the address staff open the dashboard at, used in Discord invite
  // messages (e.g. your Tailscale Funnel link). Empty = worked out automatically.
  let dashboardUrl = String(s.DASHBOARD_URL || '').trim().replace(/\/+$/, '');
  if (dashboardUrl && !/^https?:\/\/[^\s/?#]+(:\d+)?$/i.test(dashboardUrl)) {
    problems.push('DASHBOARD_URL should be a web address like https://your-mac.your-tailnet.ts.net or http://192.168.0.72:3000 (nothing after the address).');
    dashboardUrl = '';
  }
  if (dashboardOnNetwork && dashboardPassword && dashboardPassword.length < 12) problems.push('With DASHBOARD_ON_NETWORK=yes, DASHBOARD_PASSWORD must be at least 12 characters, because other devices can reach the login page.');

  if (Boolean(apiKey) !== Boolean(universeId)) {
    warnings.push('The /game commands are switched off: fill in BOTH ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID in settings.txt to switch them on.');
  }

  if (problems.length) {
    throw new ConfigError(`settings.txt needs fixing:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }

  return Object.freeze({
    token,
    serverId,
    extraServerIds,
    cookie,
    groupId,
    botAccountUserId,
    rankingRoleIds,
    groupModRoleIds,
    logChannelId,
    announcementChannelId,
    sessionReminderChannelId,
    hostRoleIds,
    shiftPingRoleId,
    trainingPingRoleId,
    trainingUniverseId,
    quizUniverseId,
    protectedRanks,
    apiKey,
    universeId,
    gameUniverseIds,
    dashboardPassword,
    dashboardPort,
    dashboardUsername,
    dashboardOnNetwork,
    dashboardUrl,
    deeplKey: String(s.DEEPL_API_KEY || "").trim(), // Translation add-on (free key from deepl.com/pro-api)
    warnings,
  });
}

module.exports = { loadConfig, parseSettings, ConfigError, SETTINGS_PATH };
