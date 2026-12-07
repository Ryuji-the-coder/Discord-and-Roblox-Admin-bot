'use strict';

/** Profile pictures for dashboard accounts: an uploaded picture (data/avatars) or their Roblox picture. */

const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { UserError } = require('../errors');

const MAX = 600 * 1024; // the page shrinks pictures to 256x256 first, so they're small
const DIR = () => path.join(DATA_DIR, 'avatars');
const safe = (name) => String(name).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40);

function kindOf(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  return null;
}

function fileOf(name) {
  for (const ext of ['png', 'jpg']) {
    const f = path.join(DIR(), `${safe(name)}.${ext}`);
    if (fs.existsSync(f)) return { file: f, type: ext === 'png' ? 'image/png' : 'image/jpeg', at: fs.statSync(f).mtimeMs };
  }
  return null;
}

function save(name, buf) {
  const kind = kindOf(buf);
  if (!kind) throw new UserError('Use a PNG or JPG picture.');
  if (buf.length > MAX) throw new UserError('That picture is too big.');
  fs.mkdirSync(DIR(), { recursive: true });
  remove(name);
  fs.writeFileSync(path.join(DIR(), `${safe(name)}.${kind}`), buf, { mode: 0o600 });
}

function remove(name) {
  for (const ext of ['png', 'jpg']) fs.rmSync(path.join(DIR(), `${safe(name)}.${ext}`), { force: true });
}

const headshots = new Map(); // robloxId -> { url, at }
async function robloxPicture(roblox, robloxId) {
  if (!robloxId || !roblox || typeof roblox.getHeadshot !== 'function') return null;
  const c = headshots.get(robloxId);
  if (c && Date.now() - c.at < 6 * 3600_000) return c.url;
  const url = await roblox.getHeadshot(robloxId).catch(() => null);
  headshots.set(robloxId, { url, at: Date.now() });
  return url;
}

/** The picture to show for an account (a URL), or null for "show their initial". */
async function pictureFor(account, prefs, roblox) {
  if (!account) return null;
  if (prefs.avatar === 'upload') {
    const f = fileOf(account.name);
    return f ? `/api/avatar/${encodeURIComponent(safe(account.name))}?v=${Math.round(f.at)}` : null;
  }
  if (prefs.avatar === 'roblox' && account.roblox) return robloxPicture(roblox, account.roblox.id);
  return null;
}

module.exports = { save, remove, fileOf, pictureFor, kindOf, MAX, safe };
