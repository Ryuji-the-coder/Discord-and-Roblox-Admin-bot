'use strict';

/**
 * Built-in: daily backups of the data folder into the "backups" folder next to it,
 * keeping the newest ones.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');

const BACKUP_DIR = path.join(path.dirname(DATA_DIR), 'backups');

const stamp = (now = Date.now()) => {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * v52: folders inside data that belong in a backup too: ban evidence pictures, saved ticket chats and
 * profile pictures. (Not "damaged" or "copies": those are only useful where they are.)
 */
const FOLDERS = ['evidence', 'transcripts', 'avatars'];

/** Copies one folder's files. link: point at the same file instead of copying it (only for files that never change). */
function copyFolder(from, to, { link = false } = {}) {
  let n = 0;
  fs.mkdirSync(to, { recursive: true });
  for (const file of fs.readdirSync(from)) {
    const a = path.join(from, file);
    const b = path.join(to, file);
    if (!fs.statSync(a).isFile() || file.endsWith('.tmp')) continue;
    if (fs.existsSync(b) && fs.statSync(a).ino === fs.statSync(b).ino && fs.statSync(a).dev === fs.statSync(b).dev) { n += 1; continue; } // already the same file
    if (link && !fs.existsSync(b)) {
      try { fs.linkSync(a, b); n += 1; continue; } catch { /* another disk: copy it */ }
    }
    fs.copyFileSync(a, b);
    n += 1;
  }
  return n;
}
const isDir = (p) => fs.existsSync(p) && fs.statSync(p).isDirectory();

/** Copies every file in the data folder. Returns the folder it made, or null if today's is already there. */
function backupNow({ dataDir = DATA_DIR, backupDir = BACKUP_DIR, keep = 14, now = Date.now(), force = false } = {}) {
  if (!fs.existsSync(dataDir)) return null;
  const name = force ? `${stamp(now)}-${new Date(now).toTimeString().slice(0, 8).replace(/:/g, '')}` : stamp(now);
  const dest = path.join(backupDir, name);
  if (!force && fs.existsSync(dest)) return null;
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(dataDir)) {
    const from = path.join(dataDir, file);
    if (fs.statSync(from).isFile() && !file.endsWith('.tmp')) fs.copyFileSync(from, path.join(dest, file));
  }
  // Evidence pictures never change, so 14 days of backups don't need 14 copies of each
  for (const f of FOLDERS) if (isDir(path.join(dataDir, f))) copyFolder(path.join(dataDir, f), path.join(dest, f), { link: f === 'evidence' });
  prune(backupDir, keep);
  return dest;
}

/** Deletes the oldest backups so only `keep` are left. */
function prune(backupDir, keep) {
  if (!fs.existsSync(backupDir)) return;
  const folders = fs.readdirSync(backupDir).filter((f) => /^\d{4}-\d{2}-\d{2}/.test(f) && fs.statSync(path.join(backupDir, f)).isDirectory()).sort();
  for (const old of folders.slice(0, Math.max(0, folders.length - keep))) fs.rmSync(path.join(backupDir, old), { recursive: true, force: true });
}

/** iCloud Drive's folder on a Mac (exists only when iCloud Drive is switched on). */
function iCloudDir(home = os.homedir()) {
  return path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
}

/** v48: Google Drive's "My Drive" folder on a Mac (Google Drive for desktop), or null. */
function googleDriveDir(home = os.homedir()) {
  const base = path.join(home, 'Library', 'CloudStorage');
  let names = [];
  try { names = fs.readdirSync(base).filter((n) => n.startsWith('GoogleDrive')).sort(); } catch { return null; }
  for (const n of names) {
    for (const sub of ['My Drive', 'Mon Drive', 'Meine Ablage']) {
      const p = path.join(base, n, sub);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/**
 * Copies a finished backup folder to iCloud Drive, Google Drive and/or another folder, keeping
 * the newest `keep` there too. Returns [{ where, ok, error }].
 */
function copyOffsite(made, { icloud = false, gdrive = false, copyTo = '', keep = 14, home = os.homedir() } = {}) {
  const results = [];
  const targets = [];
  if (gdrive) {
    const drive = googleDriveDir(home);
    if (!drive) results.push({ where: 'Google Drive', ok: false, error: "Google Drive for desktop isn't installed or signed in on this Mac (get it from google.com/drive/download)" });
    else targets.push(['Google Drive', path.join(drive, 'Roblox admin bot backups')]);
  }
  if (icloud) {
    const cloud = iCloudDir(home);
    if (!fs.existsSync(cloud)) results.push({ where: 'iCloud Drive', ok: false, error: "iCloud Drive isn't switched on for this Mac (System Settings > your name > iCloud > iCloud Drive)" });
    else targets.push(['iCloud Drive', path.join(cloud, 'Roblox admin bot backups')]);
  }
  if (copyTo) {
    const dir = copyTo.replace(/^~(?=$|\/)/, home);
    if (!path.isAbsolute(dir)) results.push({ where: copyTo, ok: false, error: 'use the full path of the folder, starting with /' });
    else if (!fs.existsSync(path.dirname(dir)) && !fs.existsSync(dir)) results.push({ where: copyTo, ok: false, error: "that folder (or the drive it's on) isn't there right now" });
    else targets.push([copyTo, dir]);
  }
  for (const [where, dir] of targets) {
    try {
      const dest = path.join(dir, path.basename(made));
      fs.mkdirSync(dest, { recursive: true });
      for (const file of fs.readdirSync(made)) {
        const a = path.join(made, file);
        if (isDir(a)) copyFolder(a, path.join(dest, file));
        else fs.copyFileSync(a, path.join(dest, file));
      }
      prune(dir, keep);
      results.push({ where, ok: true, dest });
    } catch (err) {
      results.push({ where, ok: false, error: err.message });
    }
  }
  return results;
}

function listBackups(backupDir = BACKUP_DIR) {
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir).filter((f) => /^\d{4}-\d{2}-\d{2}/.test(f)).sort().reverse();
}

/**
 * Puts a backup back: first saves today's data as "before-restore-…", then copies the backup's
 * files into the data folder. The bot must restart afterwards. Returns the name of the safety copy.
 */
function restoreBackup(name, { dataDir = DATA_DIR, backupDir = BACKUP_DIR, now = Date.now() } = {}) {
  if (!/^\w[\w.-]*$/.test(String(name))) throw new Error('Bad backup name.');
  const from = path.join(backupDir, name);
  if (!fs.existsSync(from) || !fs.statSync(from).isDirectory()) throw new Error('That backup no longer exists.');
  const safety = `before-restore-${new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
  const safeDir = path.join(backupDir, safety);
  fs.mkdirSync(safeDir, { recursive: true });
  if (fs.existsSync(dataDir)) for (const file of fs.readdirSync(dataDir)) {
    const p = path.join(dataDir, file);
    if (fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(safeDir, file));
    else if (FOLDERS.includes(file)) copyFolder(p, path.join(safeDir, file), { link: file === 'evidence' });
  }
  fs.mkdirSync(dataDir, { recursive: true });
  for (const file of fs.readdirSync(from)) {
    const p = path.join(from, file);
    if (file.endsWith('.pid')) continue; // that process has long gone
    if (fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(dataDir, file));
    else if (FOLDERS.includes(file)) copyFolder(p, path.join(dataDir, file));
  }
  return safety;
}

/**
 * v49: checks a backup could really be restored: every file can be read, every .json file is valid,
 * and nothing in today's data folder is missing from it. Doesn't change anything.
 * Returns { ok, name, files, bytes, bad: [file], missing: [file] }.
 */
function checkBackup(name, { dataDir = DATA_DIR, backupDir = BACKUP_DIR } = {}) {
  if (!/^\w[\w.-]*$/.test(String(name))) throw new Error('Bad backup name.');
  const dir = path.join(backupDir, name);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('That backup no longer exists.');
  const out = { ok: true, name, files: 0, bytes: 0, bad: [], missing: [] };
  const inBackup = new Set();
  for (const file of fs.readdirSync(dir)) {
    const p = path.join(dir, file);
    if (!fs.statSync(p).isFile()) continue;
    inBackup.add(file);
    out.files += 1;
    try {
      const text = fs.readFileSync(p, 'utf8');
      out.bytes += Buffer.byteLength(text);
      if (file.endsWith('.json') && text.trim()) JSON.parse(text);
    } catch {
      out.bad.push(file);
    }
  }
  if (fs.existsSync(dataDir)) {
    for (const file of fs.readdirSync(dataDir)) {
      // files the bot makes while running (process ID, half-written saves) don't need to be in a backup
      if (/\.(tmp|pid|lock)$/.test(file) || !file.endsWith('.json')) continue;
      if (fs.statSync(path.join(dataDir, file)).isFile() && !inBackup.has(file)) out.missing.push(file);
    }
  }
  out.ok = out.files > 0 && out.bad.length === 0;
  return out;
}

/** One line about a check, for the dashboard and Discord. */
function describeCheck(r) {
  if (!r.ok && !r.files) return `The backup from ${r.name} is empty.`;
  const size = r.bytes > 1e6 ? `${(r.bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(r.bytes / 1e3))} KB`;
  let text = r.ok ? `The backup from ${r.name} looks good: ${r.files} files (${size}) can all be read.` : `The backup from ${r.name} has ${r.bad.length} damaged file${r.bad.length === 1 ? '' : 's'}: ${r.bad.slice(0, 5).join(', ')}.`;
  if (r.missing.length) text += ` It doesn't have ${r.missing.length} file${r.missing.length === 1 ? '' : 's'} that the bot has now (${r.missing.slice(0, 5).join(', ')}): those are newer than the backup, and would start empty if you restored it.`;
  return text;
}

module.exports = { backupNow, prune, listBackups, copyOffsite, iCloudDir, googleDriveDir, restoreBackup, checkBackup, describeCheck, BACKUP_DIR };
