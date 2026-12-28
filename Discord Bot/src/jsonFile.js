'use strict';

/** Reads and safely rewrites one small JSON file in the data folder. */

const fs = require('node:fs');
const path = require('node:path');

/**
 * v50.1: before the bot starts a damaged data file fresh, it keeps a copy in data/damaged
 * (the next save would otherwise replace the file, and what was in it would be gone for good).
 * Keeps the newest 3 copies of each file. Returns the copy's path, or null.
 */
function keepDamaged(file, why = '') {
  try {
    if (!fs.existsSync(file) || !fs.statSync(file).size) return null;
    const dir = path.join(path.dirname(file), 'damaged');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(file);
    const copy = path.join(dir, `${base}.${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`);
    fs.copyFileSync(file, copy);
    const old = fs.readdirSync(dir).filter((n) => n.startsWith(`${base}.`)).sort();
    for (const n of old.slice(0, Math.max(0, old.length - 3))) fs.rmSync(path.join(dir, n), { force: true });
    console.warn(`[data] ${base} was damaged${why ? ` (${why})` : ''}. A copy is in data/damaged, and a backup can put the old data back.`);
    return copy;
  } catch {
    return null;
  }
}

function readJson(file, fallback) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value === null || value === undefined) return fallback;
    // v50.1: a file that should hold a list or a record but holds plain text or a number is damaged
    if (fallback !== null && typeof fallback === 'object' && typeof value !== 'object') {
      keepDamaged(file, 'not the right kind of data');
      return fallback;
    }
    return value;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      keepDamaged(file, err.message);
      console.warn(`[data] Couldn't read ${file} (${err.message}). Starting fresh.`);
    }
    return fallback;
  }
}

/** v50.1: a record ({ key: value }) from a data file, or {} if it's missing or damaged (a copy of a damaged one is kept). */
function readRecord(file, label = '') {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value === null || value === undefined) return {};
    if (typeof value !== 'object' || Array.isArray(value)) {
      keepDamaged(file, 'not the right kind of data');
      return {};
    }
    return value;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      keepDamaged(file, err.message);
      console.warn(`[data] Couldn't read ${file} (${err.message}). Starting with ${label || 'nothing in it'}.`);
    }
    return {};
  }
}

let seq = 0;
/**
 * v50: a temporary file name of its own for every save (process ID + counter), so two saves can never
 * share one temporary file. (Before, two copies of the bot running from one folder took each other's
 * temporary file, which showed as "ENOENT: no such file or directory, rename ...json.tmp".)
 */
function tempFor(file) {
  seq = (seq + 1) % 1e6;
  return `${file}.${process.pid}-${seq}.tmp`;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = tempFor(file);
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}

/** v52: saves text only this account can read, all or nothing (a crash half way can't leave half a file). */
function writePrivate(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = tempFor(file);
  fs.writeFileSync(temp, text, { mode: 0o600 });
  fs.renameSync(temp, file);
}

/** v52: removes temporary files left by a save that never finished (over an hour old). Returns how many. */
function cleanTemps(dir, now = Date.now()) {
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/\.json(\.\d+-\d+)?\.tmp$/.test(f)) continue;
      const p = path.join(dir, f);
      try {
        if (now - fs.statSync(p).mtimeMs < 3_600_000) continue;
        fs.rmSync(p, { force: true });
        n += 1;
      } catch { /* gone already */ }
    }
  } catch { /* no data folder yet */ }
  return n;
}

module.exports = { readJson, readRecord, writeJson, writePrivate, cleanTemps, tempFor, keepDamaged };
