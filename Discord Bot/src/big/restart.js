'use strict';

/**
 * v49.1: restarting the bot (after an update, a settings change, "Restart the bot" or a rollback)
 * works however the bot was started:
 *  - automatic start on the Mac (launchd) or Docker: exit with code 75 and they start it again;
 *  - started by hand (a Terminal window, npm start...): nothing would start it again, so the bot
 *    starts a new copy of itself in the background first, then exits.
 *
 * It also keeps track of updates (data/update-status.json): if a new version can't start three
 * times in a row, the bot puts the previous version back by itself and says why on the dashboard.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const BOT_DIR = path.join(__dirname, '..', '..');
const STATUS_FILE = () => path.join(process.env.BOT_DATA_DIR || path.join(BOT_DIR, 'data'), 'update-status.json');
const MAX_TRIES = 3;

/** How the bot is kept running: 'launchd' | 'docker' | 'pm2' | 'none'. */
function supervisor(env = process.env) {
  if (env.BOT_IN_DOCKER === '1') return 'docker';
  if (env.XPC_SERVICE_NAME && /bot/i.test(env.XPC_SERVICE_NAME) && env.XPC_SERVICE_NAME !== '0') return 'launchd';
  if (env.pm_id !== undefined || env.PM2_HOME) return 'pm2';
  return 'none';
}

function readStatus() {
  try { return JSON.parse(fs.readFileSync(STATUS_FILE(), 'utf8')); } catch { return null; }
}

function writeStatus(s) {
  try {
    fs.mkdirSync(path.dirname(STATUS_FILE()), { recursive: true });
    fs.writeFileSync(STATUS_FILE(), JSON.stringify(s, null, 2));
  } catch {
    // never stop a restart over this
  }
}

/** Starts a new copy of the bot in the background (used when nothing else would). */
function relaunch() {
  const logDir = path.join(BOT_DIR, 'logs');
  try { fs.mkdirSync(logDir, { recursive: true }); } catch { /* fine */ }
  let out = 'ignore';
  try { out = fs.openSync(path.join(logDir, 'bot.log'), 'a'); } catch { /* fine */ }
  // Wait until this copy has gone (so the "already running" check passes), then start.
  const script = `const {spawn}=require('node:child_process');const pid=${process.pid};const t=setInterval(()=>{try{process.kill(pid,0)}catch{clearInterval(t);spawn(process.execPath,${JSON.stringify(process.argv.slice(1))},{cwd:${JSON.stringify(process.cwd())},detached:true,stdio:['ignore',${typeof out === 'number' ? 'process.stdout' : "'ignore'"},${typeof out === 'number' ? 'process.stdout' : "'ignore'"}]}).unref();setTimeout(()=>process.exit(0),200)}},300);setTimeout(()=>process.exit(1),60000);`;
  const child = spawn(process.execPath, ['-e', script], { cwd: process.cwd(), detached: true, stdio: ['ignore', out, out], env: process.env });
  child.unref();
}

/**
 * Restarts the bot in `ms` milliseconds. Returns a sentence for the dashboard about what happens.
 * update: { from, to, copy } when this restart finishes an update (so it can be undone if it won't start).
 */
function restart(ms = 1000, update = null, { exit = (code) => process.exit(code) } = {}) {
  if (update) writeStatus({ state: 'starting', from: update.from || '', to: update.to || '', copy: update.copy || '', tries: 0, at: Date.now(), error: '' });
  const how = supervisor();
  setTimeout(() => {
    if (how === 'none') {
      try { relaunch(); } catch (err) { console.error(`Couldn't start a new copy of the bot: ${err.message}`); }
    }
    exit(75);
  }, ms);
  return how === 'none'
    ? 'The bot is restarting by itself (it was started by hand, so it opens a new copy in the background; its messages go to logs/bot.log).'
    : 'The bot is restarting.';
}

/** Call first thing at start. Counts tries of a new update and goes back if it keeps failing. */
function onStart({ rollback, exit = (code) => process.exit(code), log = console.log } = {}) {
  const s = readStatus();
  if (!s || s.state !== 'starting') return s;
  s.tries = (Number(s.tries) || 0) + 1;
  if (s.tries > MAX_TRIES && s.copy && typeof rollback === 'function') {
    try {
      rollback(s.copy);
      writeStatus({ ...s, state: 'rolledback', at: Date.now() });
      log(`Update to ${s.to} didn't start ${MAX_TRIES} times (${s.error || 'no reason given'}), so the previous version (${s.from}) was put back.`);
      exit(75);
      return s;
    } catch (err) {
      s.error = `${s.error ? `${s.error} ` : ''}(going back didn't work either: ${err.message})`;
    }
  }
  writeStatus(s);
  return s;
}

/** Call when the bot is fully running (logged in to Discord). */
function onReady() {
  const s = readStatus();
  if (s && s.state === 'starting') writeStatus({ ...s, state: 'done', at: Date.now() });
}

/**
 * Call when the bot stops because of a problem at start (so the dashboard can show why).
 * Started by hand, nothing would try again, so a failing new update is undone straight away
 * and the old version started. Returns true if it's restarting.
 */
function onFail(message, { rollback, blame = true, exit = (code) => process.exit(code) } = {}) {
  const s = readStatus();
  if (!s || s.state !== 'starting') return false;
  if (!blame) {
    // v52: no internet, Roblox or Discord down, or another copy already running: that isn't the new
    // version's fault, so this try doesn't count and the old version isn't put back
    writeStatus({ ...s, tries: Math.max(0, (Number(s.tries) || 0) - 1) });
    return false;
  }
  s.error = String(message).split('\n')[0].slice(0, 300);
  writeStatus(s);
  if (supervisor() === 'none' && s.copy && typeof rollback === 'function') {
    try {
      rollback(s.copy);
      writeStatus({ ...s, state: 'rolledback', at: Date.now() });
      console.error(`The update to ${s.to} couldn't start, so the previous version (${s.from}) was put back and is starting now.`);
      relaunch();
      exit(75);
      return true;
    } catch (err) {
      writeStatus({ ...s, error: `${s.error} (going back didn't work either: ${err.message})` });
    }
  }
  return false;
}

/** For the dashboard: the last update's result, if it's less than a week old. */
function lastUpdate(now = Date.now()) {
  const s = readStatus();
  if (!s || now - (Number(s.at) || 0) > 7 * 86400_000) return null;
  return { state: s.state, from: s.from, to: s.to, error: s.error || '', at: s.at, tries: s.tries || 0 };
}

module.exports = { supervisor, restart, onStart, onReady, onFail, lastUpdate, readStatus, writeStatus, MAX_TRIES, STATUS_FILE };
