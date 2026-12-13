'use strict';

/**
 * v49: keeps settings.txt (Discord token, Roblox cookie, API key) and the data folder readable by
 * the bot's own account only. On a Mac or a NAS other accounts and apps could otherwise read them.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

/** Who else can read it? 'private' | 'shared' | 'unknown' (e.g. Windows or a share that ignores it). */
function status(file) {
  try {
    if (process.platform === 'win32') return 'unknown';
    const mode = fs.statSync(file).mode & 0o777;
    return mode & 0o077 ? 'shared' : 'private';
  } catch {
    return 'unknown';
  }
}

function tighten(file, mode) {
  try {
    if (!fs.existsSync(file)) return false;
    fs.chmodSync(file, mode);
    return true;
  } catch {
    return false;
  }
}

/** Run at start: settings.txt and saved copies 600, data and backups folders 700. */
function protect(root = ROOT) {
  if (process.platform === 'win32') return { settings: 'unknown' };
  const settings = path.join(root, 'settings.txt');
  tighten(settings, 0o600);
  tighten(path.join(root, 'data'), 0o700);
  const backups = path.join(root, 'backups');
  tighten(backups, 0o700);
  try {
    for (const n of fs.readdirSync(backups)) if (/^settings-.*\.txt$/.test(n)) tighten(path.join(backups, n), 0o600);
  } catch {
    // no backups yet
  }
  return { settings: status(settings), data: status(path.join(root, 'data')) };
}

module.exports = { protect, status, ROOT };
