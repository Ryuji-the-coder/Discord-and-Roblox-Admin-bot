'use strict';

/**
 * The picture on the phone home screen (and the browser tab) for the dashboard.
 * 1. A picture the owner uploaded on the dashboard (data/app-icon.png or .jpg), else
 * 2. The Roblox group's icon (downloaded and saved, refreshed daily), else
 * 3. The built-in "D".
 */

const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('./listStore');
const { UserError } = require('./errors');

const MAX = 3 * 1024 * 1024;
const files = { png: path.join(DATA_DIR, 'app-icon.png'), jpg: path.join(DATA_DIR, 'app-icon.jpg') };
const groupFile = path.join(DATA_DIR, 'app-icon-group.png');

function kindOf(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  return null;
}

function uploaded() {
  for (const [kind, f] of Object.entries(files)) if (fs.existsSync(f)) return { file: f, type: kind === 'png' ? 'image/png' : 'image/jpeg' };
  return null;
}

/** The icon to serve now: { body, type, source } or null (use the built-in one). */
function current() {
  const up = uploaded();
  if (up) return { body: fs.readFileSync(up.file), type: up.type, source: 'uploaded' };
  if (fs.existsSync(groupFile)) return { body: fs.readFileSync(groupFile), type: 'image/png', source: 'group' };
  return null;
}

function save(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw new UserError('Pick a picture first.');
  if (buf.length > MAX) throw new UserError('That picture is too big. Use one under 3 MB.');
  const kind = kindOf(buf);
  if (!kind) throw new UserError('Use a PNG or JPG picture. (On iPhone, a screenshot is a PNG.)');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const f of Object.values(files)) fs.rmSync(f, { force: true });
  fs.writeFileSync(files[kind], buf);
  return kind;
}

function reset() {
  for (const f of Object.values(files)) fs.rmSync(f, { force: true });
}

/** Saves the Roblox group icon (if it's changed or we don't have it yet). */
async function refreshGroupIcon(roblox, fetchImpl = globalThis.fetch) {
  if (!roblox || !roblox.getGroupIcon || typeof fetchImpl !== 'function') return false;
  const fresh = fs.existsSync(groupFile) && Date.now() - fs.statSync(groupFile).mtimeMs < 24 * 3600_000;
  if (fresh) return false;
  const url = await roblox.getGroupIcon().catch(() => null);
  if (!url || !/^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(url)) return false;
  const res = await fetchImpl(url).catch(() => null);
  if (!res || !res.ok) return false;
  const buf = Buffer.from(await res.arrayBuffer());
  if (kindOf(buf) !== 'png' || buf.length > MAX) return false;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(groupFile, buf);
  return true;
}

module.exports = { current, save, reset, refreshGroupIcon, kindOf, MAX };
