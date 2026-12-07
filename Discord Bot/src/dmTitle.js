'use strict';

/** The title on Discord DMs sent from the Players page. Each dashboard account can set its own. */

const path = require('node:path');
const { DATA_DIR } = require('./listStore');
const { readJson, writeJson } = require('./jsonFile');
const { UserError } = require('./errors');

const DEFAULT_TITLE = 'Message from the staff team';
const FILE = path.join(DATA_DIR, 'dm-titles.json');

let saved = null;
const load = () => (saved || (saved = readJson(FILE, {}) || {}));

function savedTitle(accountName) {
  return load()[String(accountName).toLowerCase()] || DEFAULT_TITLE;
}

function saveTitle(accountName, title) {
  const all = load();
  const key = String(accountName).toLowerCase();
  if (!title || title === DEFAULT_TITLE) delete all[key];
  else all[key] = title;
  writeJson(FILE, all);
}

/**
 * Fills in the title: {me} = you (your Roblox name, or your account name), {player} = who it goes to,
 * {date} = today's date (UK). Max 200 characters.
 */
function fillTitle(template, { me, player, now = Date.now() }) {
  const raw = String(template || '').replace(/\s+/g, ' ').trim() || DEFAULT_TITLE;
  if (raw.length > 120) throw new UserError('Keep the title to 120 characters or fewer.');
  const unknown = (raw.match(/\{[^}]*\}/g) || []).filter((t) => !/^\{(me|player|date)\}$/i.test(t));
  if (unknown.length) throw new UserError(`The title has ${unknown[0]}, which isn't one of {me}, {player} or {date}.`);
  const date = new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  return raw.replace(/\{me\}/gi, me).replace(/\{player\}/gi, player).replace(/\{date\}/gi, date).slice(0, 200);
}

module.exports = { DEFAULT_TITLE, savedTitle, saveTitle, fillTitle };
