'use strict';

/** v42 data (data/more-tools.json): handbook, peer feedback, ban templates, evidence list, mistakes, goals, player counts and more. */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const FILE = path.join(DATA_DIR, 'more-tools.json');
const EMPTY = () => ({
  handbook: [],
  feedback: [],
  templates: [],
  evidence: {},
  mistakes: [],
  goals: [],
  counts: [],
  reminded: {},
  offenders: {},
  season: null,
  quiz: null,
  rankshop: null,
  menu: null,
  wordfilter: { words: [], ruleId: null },
  report: { lastDay: '' },
  goalPosts: {},
});

class BigStore {
  constructor(file = FILE) {
    this.file = file;
    this.d = { ...EMPTY(), ...readJson(file, {}) };
  }
  save() {
    writeJson(this.file, this.d);
  }
}

const newId = () => crypto.randomBytes(5).toString('hex');

/** One store per bot (shared by every Discord server). */
function bs(ctx) {
  const root = ctx.rootCtx || ctx;
  if (!root.bigStore) root.bigStore = new BigStore(root.bigStorePath || FILE);
  return root.bigStore;
}

module.exports = { BigStore, bs, newId, FILE };
