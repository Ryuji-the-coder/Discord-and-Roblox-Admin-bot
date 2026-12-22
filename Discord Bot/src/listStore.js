'use strict';

/**
 * Lists of entries saved per ID in a JSON file, so they survive restarts.
 * Used for Discord warnings, Roblox strikes and the Roblox action history.
 */

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'data');

class ListStore {
  constructor(file, { maxPerKey = 0 } = {}) {
    this.file = file;
    this.maxPerKey = maxPerKey;
    this.data = {};
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn(`[data] Couldn't read ${file} (${err.message}). Starting with an empty list.`);
      }
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = require('./jsonFile').tempFor(this.file);
    fs.writeFileSync(temp, JSON.stringify(this.data, null, 2));
    fs.renameSync(temp, this.file);
  }

  /** Adds an entry (stamped with the current time) and returns how many the ID now has. */
  add(key, entry) {
    const id = String(key);
    const list = this.data[id] || (this.data[id] = []);
    list.push({ ...entry, at: Date.now() });
    if (this.maxPerKey && list.length > this.maxPerKey) list.splice(0, list.length - this.maxPerKey);
    this.save();
    return list.length;
  }

  list(key) {
    const id = String(key);
    return this.data[id] ? [...this.data[id]] : [];
  }

  /** Removes the entries for an ID that pass the test, and returns them. */
  removeWhere(key, test) {
    const id = String(key);
    const list = this.data[id] || [];
    const keep = [];
    const gone = [];
    for (const entry of list) (test(entry) ? gone : keep).push(entry);
    if (gone.length) {
      if (keep.length) this.data[id] = keep;
      else delete this.data[id];
      this.save();
    }
    return gone;
  }

  /** Removes every entry for an ID and returns how many were removed. */
  clear(key) {
    const id = String(key);
    const count = this.data[id] ? this.data[id].length : 0;
    delete this.data[id];
    if (count) this.save();
    return count;
  }
}

module.exports = { ListStore, DATA_DIR };
