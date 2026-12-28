'use strict';

/**
 * Running the bot from the dashboard (owner only):
 * one-tap updates, the settings editor, the "what's broken" check-up,
 * the error log and the storage page.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { UserError } = require('../errors');
const { readZip } = require('./unzip');

const BOT_DIR = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(BOT_DIR, 'data');
const LOG_FILE = path.join(BOT_DIR, 'logs', 'bot.log');
const BACKUP_DIR = path.join(BOT_DIR, 'backups');
// Never touched by an update
const KEEP = new Set(['settings.txt', 'data', 'logs', 'backups', 'node_modules', '.git', '.update']);

// ------------------------------------------------------------------ one-tap updates

/** Works out where the bot's files sit inside an update zip. */
function inspectUpdate(buf) {
  const entries = readZip(buf);
  const names = entries.map((e) => e.name);
  let prefix = null;
  for (const n of names) {
    const m = /^(.*?)src\/index\.js$/.exec(n);
    if (m && (m[1] === '' || /^[^/]+\/$/.test(m[1]))) { prefix = m[1]; break; }
  }
  if (prefix === null) throw new UserError("This isn't a bot update. Upload the bot zip, as you downloaded it.");
  const files = [];
  for (const e of entries) {
    if (!e.name.startsWith(prefix)) continue;
    const rel = e.name.slice(prefix.length);
    if (!rel || rel.startsWith('/') || rel.split('/').some((part) => part === '..' || part === '')) continue;
    const top = rel.split('/')[0];
    if (KEEP.has(top) || /\.pid$/.test(rel) || /^__MACOSX/.test(rel) || /\.DS_Store$/.test(rel)) continue;
    files.push({ rel, data: e.data });
  }
  const pkgFile = files.find((f) => f.rel === 'package.json');
  if (!pkgFile) throw new UserError('This update is missing package.json.');
  let pkg;
  try { pkg = JSON.parse(pkgFile.data.toString('utf8')); } catch { throw new UserError("This update's package.json is damaged."); }
  let current = {};
  try { current = JSON.parse(fs.readFileSync(path.join(BOT_DIR, 'package.json'), 'utf8')); } catch { current = {}; }
  // v52.1: is this older than what's installed? (Installing it would take newer features and fixes away.)
  const nums = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
  const [a, b] = [nums(pkg.version), nums(current.version)];
  const at = [0, 1, 2].find((i) => (a[i] || 0) !== (b[i] || 0));
  const older = Boolean(pkg.version && current.version && at !== undefined && (a[at] || 0) < (b[at] || 0));
  const deps = (p) => JSON.stringify(Object.entries(p.dependencies || {}).sort());
  const whatsNew = (() => {
    const f = files.find((x) => x.rel === 'src/dash/whatsnew.js');
    const m = f && /VERSION = (\d+)/.exec(f.data.toString('utf8'));
    return m ? Number(m[1]) : null;
  })();
  return { files, version: pkg.version || '', dashboardVersion: whatsNew, currentVersion: current.version || '', older, needsInstall: deps(pkg) !== deps(current), fileCount: files.length };
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name);
    const b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else fs.copyFileSync(a, b);
  }
}

/** Saves the current code (not data) so an update can be undone. Returns the folder name. */
function saveCodeCopy(botDir = BOT_DIR, now = Date.now()) {
  const name = `code-${new Date(now).toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  const dest = path.join(botDir, 'backups', name);
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(botDir, { withFileTypes: true })) {
    if (KEEP.has(e.name) || e.name.endsWith('.pid')) continue;
    const from = path.join(botDir, e.name);
    if (e.isDirectory()) copyDir(from, path.join(dest, e.name));
    else fs.copyFileSync(from, path.join(dest, e.name));
  }
  // keep the newest 5 code copies
  const all = fs.readdirSync(path.join(botDir, 'backups')).filter((n) => n.startsWith('code-')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - 5))) fs.rmSync(path.join(botDir, 'backups', old), { recursive: true, force: true });
  return name;
}

function codeCopies(botDir = BOT_DIR) {
  try { return fs.readdirSync(path.join(botDir, 'backups')).filter((n) => /^code-[\w-]+$/.test(n)).sort().reverse(); } catch { return []; }
}

/** Puts the update's files in place. The src folder is replaced whole, so removed files go too. */
function applyUpdate(info, botDir = BOT_DIR, now = Date.now()) {
  const copy = saveCodeCopy(botDir, now);
  const stage = path.join(botDir, '.update');
  fs.rmSync(stage, { recursive: true, force: true });
  for (const f of info.files) {
    const dest = path.join(stage, f.rel);
    if (!dest.startsWith(stage + path.sep)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.data);
    if (/\.command$/.test(f.rel)) fs.chmodSync(dest, 0o755);
  }
  for (const e of fs.readdirSync(stage, { withFileTypes: true })) {
    const from = path.join(stage, e.name);
    const to = path.join(botDir, e.name);
    if (e.isDirectory()) {
      fs.rmSync(to, { recursive: true, force: true });
      fs.renameSync(from, to);
    } else {
      fs.copyFileSync(from, to);
      try { fs.chmodSync(to, fs.statSync(from).mode); } catch { /* fine */ }
    }
  }
  fs.rmSync(stage, { recursive: true, force: true });
  return copy;
}

/** Puts a saved code copy back. */
function rollback(name, botDir = BOT_DIR, now = Date.now()) {
  if (!/^code-[\w-]+$/.test(String(name))) throw new UserError('Pick a saved version.');
  const from = path.join(botDir, 'backups', name);
  if (!fs.existsSync(from)) throw new UserError('That saved version is gone.');
  const files = [];
  const walk = (dir, rel = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else files.push({ rel: r, data: fs.readFileSync(path.join(dir, e.name)) });
    }
  };
  walk(from);
  if (!files.some((f) => f.rel === 'src/index.js')) throw new UserError("That saved version doesn't look complete.");
  return applyUpdate({ files }, botDir, now);
}

/** Runs "npm install" for new packages. Resolves with { ok, output }. */
function npmInstall(botDir = BOT_DIR, timeoutMs = 5 * 60_000) {
  return new Promise((resolve) => {
    const nodeDir = path.dirname(process.execPath);
    const npm = [path.join(nodeDir, 'npm'), '/opt/homebrew/bin/npm', '/usr/local/bin/npm', 'npm'].find((p) => p === 'npm' || fs.existsSync(p));
    let out = '';
    const child = spawn(npm, ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: botDir, env: { ...process.env, PATH: `${nodeDir}:${process.env.PATH || ''}` } });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (err) => { clearTimeout(timer); resolve({ ok: false, output: err.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, output: out.slice(-2000) }); });
  });
}

// ------------------------------------------------------------------ settings.txt editor

const SECRET = /(COOKIE|TOKEN|API_KEY|PASSWORD|SECRET|WEBHOOK)/;

/** Settings added in later versions: shown (and added) even when an older settings.txt doesn't have the line yet. */
const NEWER_SETTINGS = [
  { key: 'EXTRA_SERVER_IDS', after: 'DISCORD_SERVER_ID', notes: "Optional: other Discord servers the bot also works in (for example a staff or HR server). Paste each server's ID, separated by commas. They're switched on automatically, and you can swap between servers with the server button at the top of the dashboard." },
];

/** The settings, in file order, with the comment lines above each one. Secrets are never sent. */
function readSettings(file = path.join(BOT_DIR, 'settings.txt')) {
  const out = readSettingsFile(file);
  for (const n of NEWER_SETTINGS) {
    if (out.some((x) => x.key === n.key)) continue;
    const at = out.findIndex((x) => x.key === n.after);
    out.splice(at >= 0 ? at + 1 : out.length, 0, { key: n.key, secret: SECRET.test(n.key), set: false, value: '', notes: n.notes, missing: true });
  }
  return out;
}

function readSettingsFile(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  const out = [];
  let notes = [];
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('#')) { notes.push(t.replace(/^#+\s?/, '')); continue; }
    const m = /^([A-Z][A-Z0-9_]*)\s*=(.*)$/.exec(t);
    if (m) {
      const key = m[1];
      const value = m[2].trim();
      const secret = SECRET.test(key);
      out.push({ key, secret, set: value !== '', value: secret ? '' : value, notes: notes.slice(-4).join(' ').slice(0, 400) });
    }
    if (!t || m) notes = [];
  }
  return out;
}

/**
 * Changes some settings. Secrets left empty keep their current value.
 * Checks the result the same way the bot does when it starts, before saving.
 */
function saveSettings(changes, file = path.join(BOT_DIR, 'settings.txt'), now = Date.now()) {
  if (!changes || typeof changes !== 'object') throw new UserError('Nothing to save.');
  const text = fs.readFileSync(file, 'utf8');
  const known = new Set(readSettings(file).map((x) => x.key));
  const wanted = {};
  for (const [k, v] of Object.entries(changes)) {
    if (!known.has(k)) throw new UserError(`${k} isn't one of your settings.`);
    const value = String(v ?? '');
    if (/[\r\n]/.test(value)) throw new UserError(`${k} can't have more than one line.`);
    if (value.length > 4000) throw new UserError(`${k} is too long.`);
    if (SECRET.test(k) && value === '') continue; // keep the secret as it is
    wanted[k] = value;
  }
  if (!Object.keys(wanted).length) throw new UserError('Nothing changed.');
  let next = text.split(/(\r?\n)/).map((part) => {
    const m = /^(\s*)([A-Z][A-Z0-9_]*)(\s*=)(.*)$/.exec(part);
    if (m && Object.prototype.hasOwnProperty.call(wanted, m[2])) return `${m[1]}${m[2]}${m[3]}${wanted[m[2]]}`;
    return part;
  }).join('');
  // Newer settings an older settings.txt doesn't have yet: add the line (with its note) after the one it belongs with.
  const inFile = new Set(readSettingsFile(file).map((x) => x.key));
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  for (const n of NEWER_SETTINGS) {
    if (inFile.has(n.key) || !Object.prototype.hasOwnProperty.call(wanted, n.key)) continue;
    const lines = next.split(/\r?\n/);
    const at = lines.findIndex((l) => l.trim().startsWith(`${n.after}=`) || l.trim().startsWith(`${n.after} =`));
    const add = ['', `# ${n.notes}`, `${n.key}=${wanted[n.key]}`];
    if (at >= 0) lines.splice(at + 1, 0, ...add);
    else lines.push(...add);
    next = lines.join(nl);
  }

  const tmp = `${file}.check`;
  fs.writeFileSync(tmp, next, { mode: 0o600 }); // v49: only this account can read the secrets
  try {
    require('../config').loadConfig(tmp);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw new UserError(`Not saved, because the bot couldn't start with it: ${err.message}`);
  }
  fs.mkdirSync(path.join(path.dirname(file), 'backups'), { recursive: true });
  const keepCopy = path.join(path.dirname(file), 'backups', `settings-${new Date(now).toISOString().slice(0, 19).replace(/[:]/g, '-')}.txt`);
  fs.copyFileSync(file, keepCopy);
  try { fs.chmodSync(keepCopy, 0o600); } catch { /* not supported here */ }
  fs.renameSync(tmp, file);
  const copies = fs.readdirSync(path.join(path.dirname(file), 'backups')).filter((n) => /^settings-.*\.txt$/.test(n)).sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - 5))) fs.rmSync(path.join(path.dirname(file), 'backups', old), { force: true });
  return Object.keys(wanted);
}

// ------------------------------------------------------------------ error log

const REDACT = [
  [/_\|WARNING:-DO-NOT-SHARE-THIS[^\s"']*/g, '[cookie hidden]'],
  [/[A-Za-z0-9_-]{24,28}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,40}/g, '[token hidden]'],
  [/https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\S+/g, '[webhook hidden]'],
  [/[A-Za-z0-9+/]{60,}={0,2}/g, '[key hidden]'],
];

const PLAIN = [
  [/ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed/i, "The internet dropped for a moment, or a website didn't answer. Usually fixes itself."],
  [/Missing Permissions|50013/i, "The bot doesn't have a Discord permission it needs in that channel or server. Check the bot's role."],
  [/Missing Access|50001/i, "The bot can't see that Discord channel. Give its role access to the channel."],
  [/Unknown (Channel|Message|Member|Role)/i, 'Something was deleted in Discord before the bot used it (a channel, message, member or role). Check the channel settings in Add-ons.'],
  [/Used disallowed intents|disallowed intents/i, 'Turn on the intents in the Discord Developer Portal (Bot > Privileged Gateway Intents).'],
  [/TOKEN_INVALID|An invalid token/i, 'The Discord bot token is wrong. Get a new one from the Developer Portal and put it in settings.'],
  [/429|Too Many Requests|rate limit/i, 'Roblox or Discord said "slow down". The bot waits and tries again.'],
  [/401|Unauthorized|cookie/i, 'Roblox rejected the login. The cookie or API key may have changed (see the Health alerts).'],
  [/403|Forbidden|Not authorized|insufficient/i, "Roblox or Discord said the bot isn't allowed to do that. Check the API key's permissions or the bot account's rank."],
  [/5\d\d|Exception was thrown by handler|having problems/i, "Roblox had a problem on its side. Nothing to fix."],
  [/ENOSPC/i, 'The computer is out of disk space. Free some up (see Storage).'],
  [/SyntaxError|is not a function|Cannot read propert/i, 'A bug in the bot. Send a screenshot of this line to whoever updates your bot.'],
];

function readLog({ lines = 400, only = 'problems', q = '' } = {}, file = LOG_FILE) {
  let text = '';
  try {
    const st = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    const len = Math.min(st.size, 512 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    text = buf.toString('utf8');
  } catch {
    return { exists: false, entries: [] };
  }
  let list = text.split(/\r?\n/).filter((l) => l.trim());
  if (list.length && text.length >= 512 * 1024) list = list.slice(1); // first line may be cut
  const query = String(q || '').toLowerCase().slice(0, 60);
  const entries = list.map((raw) => {
    let line = raw;
    for (const [re, to] of REDACT) line = line.replace(re, to);
    const level = /error|failed|exception|❌|unhandled|crash/i.test(line) ? 'error' : /warn|⚠️|couldn't|could not/i.test(line) ? 'warning' : 'info';
    const hit = PLAIN.find(([re]) => re.test(line));
    return { line: line.slice(0, 600), level, plain: level === 'info' ? '' : hit ? hit[1] : '' };
  }).filter((e) => (only === 'all' || e.level !== 'info') && (!query || e.line.toLowerCase().includes(query)));
  return { exists: true, entries: entries.slice(-Math.min(Math.max(lines, 10), 1000)).reverse() };
}

// ------------------------------------------------------------------ storage

function sizeOf(target) {
  let total = 0;
  let files = 0;
  const walk = (p) => {
    let st;
    try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) { for (const n of fs.readdirSync(p)) walk(path.join(p, n)); } else { total += st.size; files += 1; }
  };
  walk(target);
  return { bytes: total, files };
}

function storage(botDir = BOT_DIR) {
  const data = path.join(botDir, 'data');
  const items = [];
  try {
    for (const e of fs.readdirSync(data, { withFileTypes: true })) {
      const s = sizeOf(path.join(data, e.name));
      items.push({ name: e.isDirectory() ? `${e.name}/` : e.name, bytes: s.bytes, files: s.files });
    }
  } catch { /* no data yet */ }
  items.sort((a, b) => b.bytes - a.bytes);
  const disk = require('../plus/safety').diskFree(os.homedir());
  return {
    data: items.slice(0, 40),
    dataTotal: items.reduce((n, i) => n + i.bytes, 0),
    logs: sizeOf(path.join(botDir, 'logs')),
    backups: sizeOf(path.join(botDir, 'backups')),
    backupCount: (() => { try { return fs.readdirSync(path.join(botDir, 'backups')).length; } catch { return 0; } })(),
    nodeModules: sizeOf(path.join(botDir, 'node_modules')).bytes,
    disk,
  };
}

/** Clean-ups. Returns a sentence about what was freed. */
function cleanUp(what, botDir = BOT_DIR, now = Date.now()) {
  const mb = (b) => `${Math.round((b / 1048576) * 10) / 10} MB`;
  if (what === 'logs') {
    const f = path.join(botDir, 'logs', 'bot.log');
    let freed = 0;
    try {
      const st = fs.statSync(f);
      const keep = 1024 * 1024;
      if (st.size > keep) {
        const fd = fs.openSync(f, 'r');
        const buf = Buffer.alloc(keep);
        fs.readSync(fd, buf, 0, keep, st.size - keep);
        fs.closeSync(fd);
        fs.writeFileSync(f, buf); // the running bot keeps appending to the same file
        freed = st.size - keep;
      }
    } catch { /* no log */ }
    for (const n of (() => { try { return fs.readdirSync(path.join(botDir, 'logs')); } catch { return []; } })()) {
      if (n !== 'bot.log') { const p = path.join(botDir, 'logs', n); freed += sizeOf(p).bytes; fs.rmSync(p, { recursive: true, force: true }); }
    }
    return `Freed ${mb(freed)} of old log lines. The newest 1 MB is kept.`;
  }
  if (what === 'backups') {
    const dir = path.join(botDir, 'backups');
    let names = [];
    try { names = fs.readdirSync(dir); } catch { names = []; }
    const daily = names.filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n)).sort();
    const remove = daily.slice(0, Math.max(0, daily.length - 7));
    let freed = 0;
    for (const n of remove) { freed += sizeOf(path.join(dir, n)).bytes; fs.rmSync(path.join(dir, n), { recursive: true, force: true }); }
    return remove.length ? `Removed ${remove.length} old daily backups (${mb(freed)}). The newest 7 are kept.` : 'There are 7 or fewer daily backups, so nothing was removed.';
  }
  if (what === 'transcripts') {
    const dir = path.join(botDir, 'data', 'transcripts');
    let freed = 0;
    let count = 0;
    try {
      for (const n of fs.readdirSync(dir)) {
        const p = path.join(dir, n);
        const st = fs.statSync(p);
        if (now - st.mtimeMs > 90 * 86_400_000) { freed += sizeOf(p).bytes; count += 1; fs.rmSync(p, { recursive: true, force: true }); }
      }
    } catch { /* none */ }
    return `Removed ${count} ticket transcripts older than 90 days (${mb(freed)}).`;
  }
  throw new UserError('Unknown clean-up.');
}

// ------------------------------------------------------------------ "what's broken" check-up

async function checkup(ctx, client, { addons } = {}) {
  const out = [];
  const add = (area, ok, text, fix = '') => out.push({ area, ok, text, fix });
  // Discord
  const ready = Boolean(client && typeof client.isReady === 'function' ? client.isReady() : client && client.user);
  add('Discord', ready, ready ? `Connected as ${client.user ? client.user.tag : 'the bot'}.` : 'The bot is not connected to Discord.', ready ? '' : 'Check the internet, and that DISCORD_TOKEN in Settings is right.');
  if (ready && ctx.config.serverId) {
    const guild = client.guilds.cache.get(String(ctx.config.serverId));
    add('Discord server', Boolean(guild), guild ? `In ${guild.name}.` : "The bot isn't in the server set in DISCORD_SERVER_ID.", guild ? '' : 'Invite the bot to your server again, or fix the server ID in Settings.');
    if (guild && ctx.config.logChannelId) {
      const ch = guild.channels.cache.get(String(ctx.config.logChannelId));
      const me = guild.members.me;
      const canSend = Boolean(ch && me && ch.permissionsFor && ch.permissionsFor(me) && ch.permissionsFor(me).has(['ViewChannel', 'SendMessages', 'EmbedLinks']));
      add('Log channel', canSend, canSend ? `Posting logs in #${ch.name}.` : ch ? `The bot can't post in #${ch.name}.` : "The log channel in settings doesn't exist any more.", canSend ? '' : 'Give the bot View, Send Messages and Embed Links in the log channel, or pick another channel in Settings.');
    }
  }
  // Roblox
  try {
    const r = await require('../addons/health').runChecks(ctx);
    if (r.cookie !== null) add('Roblox login (cookie)', r.cookie, r.cookie ? 'Working.' : r.errors.cookie || 'Not working.', r.cookie ? '' : 'Log in to the bot account in a private window, copy a new .ROBLOSECURITY cookie, and paste it into ROBLOX_COOKIE in Settings.');
    if (r.apikey !== null) add('Roblox API key', r.apikey, r.apikey ? 'Working.' : r.errors.apikey || 'Not working.', r.apikey ? '' : 'Creator Hub > Open Cloud > API Keys: check the key is active and has all your games, then paste it into ROBLOX_API_KEY.');
  } catch (err) {
    add('Roblox', false, err.message, '');
  }
  // Dashboard link
  const url = String(ctx.config.dashboardUrl || '');
  const local = !url || /^https?:\/\/(localhost|127\.)/i.test(url);
  add('Dashboard address', !local, local ? 'DASHBOARD_URL is empty or only works on this computer, so links (like welcome emails) won\'t work on other devices.' : `Links use ${url}.`, local ? 'Put your Tailscale address (ending .ts.net) in DASHBOARD_URL in Settings.' : '');
  // Disk
  try {
    const d = require('../plus/safety').diskFree(os.homedir());
    if (d) {
      const gb = Math.round((d.free / 1073741824) * 10) / 10;
      const ok = gb >= 2;
      add('Disk space', ok, `${gb} GB free.`, ok ? '' : 'Free up space on the computer, or clean up in Storage below.');
    }
  } catch { /* unknown */ }
  // Data folder writable
  try {
    const probe = path.join(DATA_DIR, '.write-check');
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    add('Data folder', true, 'The bot can save its data.');
  } catch (err) {
    add('Data folder', false, `The bot can't save its data (${err.code || err.message}).`, 'Check the bot folder is not on a full or read-only drive.');
  }
  // Backups
  try {
    const { listBackups } = require('../addons/backups');
    const list = listBackups();
    const on = ctx.addons && ctx.addons.enabled('backups');
    if (!on) add('Backups', false, 'Daily backups are switched off.', 'Turn on "Daily backups" in Add-ons.');
    else {
      const newest = list[0] ? Date.parse(list[0].slice(0, 10)) : 0;
      const fresh = newest && Date.now() - newest < 3 * 86_400_000;
      add('Backups', Boolean(fresh), list.length ? `Newest backup: ${list[0].slice(0, 10)}.` : 'No backups yet.', fresh ? '' : 'Check Daily backups in Add-ons. One should be made every day.');
    }
  } catch { /* skip */ }
  // Add-ons switched on but missing a required setting
  if (addons) {
    for (const [name, def] of Object.entries(addons)) {
      if (!ctx.addons.enabled(name)) continue;
      const s = ctx.addons.settings(name);
      const missing = (def.fields || []).filter((f) => f.required && !String(s[f.key] ?? '').trim());
      if (missing.length) add(`Add-on: ${def.title}`, false, `Missing: ${missing.map((f) => f.label).join(', ')}.`, `Open Add-ons > ${def.title} and fill it in.`);
    }
  }
  // Node and memory
  const major = Number(process.versions.node.split('.')[0]);
  add('Node.js', major >= 18, `Version ${process.version}.`, major >= 18 ? '' : 'Install Node.js 18 or newer from nodejs.org.');
  const mem = Math.round(process.memoryUsage().rss / 1048576);
  add('Memory', mem < 900, `${mem} MB used.`, mem < 900 ? '' : 'Restart the bot. If it keeps growing, send a screenshot of the error log.');
  return out;
}

/** Restarts the bot (the automatic start brings it straight back). */
/** Restarts the bot (works with automatic start, Docker, or a bot started by hand). Returns a sentence about it. */
function restartSoon(ms = 1000, update = null) {
  return require('./restart').restart(ms, update);
}

module.exports = { inspectUpdate, applyUpdate, rollback, codeCopies, npmInstall, readSettings, saveSettings, readLog, storage, cleanUp, checkup, restartSoon, BOT_DIR, KEEP };
