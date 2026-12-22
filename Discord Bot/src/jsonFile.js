'use strict';

/** Reads and safely rewrites one small JSON file in the data folder. */

const fs = require('node:fs');
const path = require('node:path');

function readJson(file, fallback) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value === null || value === undefined ? fallback : value;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`[data] Couldn't read ${file} (${err.message}). Starting fresh.`);
    return fallback;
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

module.exports = { readJson, writeJson, tempFor };
