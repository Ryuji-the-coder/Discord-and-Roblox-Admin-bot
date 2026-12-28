'use strict';

/**
 * v50: notices when two copies of the bot run from the same folder (for example one started in
 * Terminal and one by automatic start, or the Mac and the NAS sharing one folder). Each copy writes
 * a small "I'm alive" file in data/copies every 30 seconds; if another copy's file is fresh, both
 * copies warn. Also warns if the folder is somewhere iCloud syncs (the Desktop or Documents with
 * "Desktop & Documents Folders" on, or iCloud Drive), which can take files away while the bot uses them.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BEAT_MS = 30_000;
const FRESH_MS = 95_000;

function dirOf(dataDir) { return path.join(dataDir, 'copies'); }
function me() { return `${os.hostname().replace(/[^\w.-]/g, '_')}-${process.pid}`; }

/** A copy from this same computer whose process has ended. */
function gone(o) {
  if (!o || o.host !== os.hostname() || !Number.isInteger(o.pid) || o.pid === process.pid || process.env.BOT_IN_DOCKER === '1' || o.docker) return false;
  try {
    process.kill(o.pid, 0);
    return false;
  } catch (err) {
    return err.code === 'ESRCH';
  }
}

/** Writes this copy's file and returns the other copies that look alive. */
function beat(dataDir, now = Date.now(), id = me()) {
  const dir = dirOf(dataDir);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* fine */ }
  const mine = { id, host: os.hostname(), pid: process.pid, folder: path.resolve(dataDir, '..'), started: beat.started || (beat.started = now), at: now, runsBy: require('../big/restart').supervisor(), docker: process.env.BOT_IN_DOCKER === '1' };
  try { fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(mine)); } catch { /* read-only? */ }
  const others = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { names = []; }
  for (const n of names) {
    if (!n.endsWith('.json') || n === `${id}.json`) continue;
    const file = path.join(dir, n);
    try {
      const o = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (gone(o)) fs.rmSync(file, { force: true }); // v52: it crashed or was force-quit, so it can't be running
      else if (now - Number(o.at) < FRESH_MS) others.push(o);
      else if (now - Number(o.at) > 24 * 3600_000) fs.rmSync(file, { force: true }); // tidy up old ones
    } catch {
      // half-written: ignore
    }
  }
  return others;
}

function stop(dataDir, id = me()) {
  try { fs.rmSync(path.join(dirOf(dataDir), `${id}.json`), { force: true }); } catch { /* fine */ }
}

/** Is this folder somewhere iCloud syncs? Returns a short reason or ''. */
function icloudReason(folder, { home = os.homedir(), platform = process.platform, exists = fs.existsSync } = {}) {
  if (platform !== 'darwin') return '';
  const f = path.resolve(folder);
  if (f.includes('/Library/Mobile Documents/') || f.includes('/Library/CloudStorage/')) return 'The bot folder is inside iCloud Drive or another cloud drive.';
  const cloud = path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  for (const name of ['Desktop', 'Documents']) {
    const inside = f === path.join(home, name) || f.startsWith(`${path.join(home, name)}/`);
    if (inside && exists(path.join(cloud, name))) return `The bot folder is in your ${name} folder, and iCloud syncs it ("Desktop & Documents Folders" is on).`;
  }
  return '';
}

/** Starts the checks. Calls onChange(state) when a second copy appears or goes. */
function watch(dataDir, onChange, { every = BEAT_MS } = {}) {
  let last = '';
  const run = () => {
    const others = beat(dataDir);
    const key = others.map((o) => o.id).sort().join(',');
    const state = { others, icloud: icloudReason(path.resolve(dataDir, '..')) };
    watch.state = state;
    if (key !== last) {
      last = key;
      try { onChange(state); } catch { /* never stop the bot over this */ }
    }
  };
  run();
  const t = setInterval(run, every);
  t.unref();
  const bye = () => stop(dataDir);
  process.once('exit', bye);
  return { stop: () => { clearInterval(t); bye(); } };
}
watch.state = { others: [], icloud: '' };

/** A sentence describing the other copies (for the dashboard and Discord). */
function describe(others) {
  return others.map((o) => `${o.host === os.hostname() ? 'this computer' : o.host} (process ${o.pid}${o.runsBy === 'launchd' ? ', automatic start' : o.runsBy === 'docker' ? ', Docker' : o.runsBy === 'none' ? ', started by hand' : ''})`).join(' and ');
}

module.exports = { beat, stop, watch, icloudReason, describe, BEAT_MS, FRESH_MS };
