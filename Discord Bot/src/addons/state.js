'use strict';

/** Small things the add-ons remember between restarts (data/addon-state.json). */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

class AddonState {
  constructor(file = path.join(DATA_DIR, 'addon-state.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.data = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  get(key, fallback = null) {
    return key in this.data ? this.data[key] : fallback;
  }

  set(key, value) {
    this.data[key] = value;
    writeJson(this.file, this.data);
  }
}

module.exports = { AddonState };
