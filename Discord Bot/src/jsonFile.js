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

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}

module.exports = { readJson, writeJson };
