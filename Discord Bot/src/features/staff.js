'use strict';

/**
 * Staff tools for the dashboard:
 *  - PromotionStore: staff suggest someone for promotion; managers approve or deny.
 *  - TrainingStore: who passed which training, when, and who trained them.
 * Saved in data/promotion-requests.json and data/training.json.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { UserError } = require('../errors');

const DEFAULT_TRAININGS = ['Cashier', 'Kitchen', 'Host'];

class PromotionStore {
  constructor(file = path.join(DATA_DIR, 'promotion-requests.json')) {
    this.file = file;
    const saved = readJson(file, { items: [] });
    this.items = Array.isArray(saved.items) ? saved.items : [];
  }

  save() {
    this.items = this.items.slice(-300);
    writeJson(this.file, { items: this.items });
  }

  get(id) {
    return this.items.find((x) => x.id === String(id)) || null;
  }

  pending() {
    return this.items.filter((x) => x.status === 'pending');
  }

  list() {
    return [...this.items].sort((a, b) => b.created - a.created);
  }

  forUser(robloxId) {
    return this.list().filter((x) => String(x.robloxId) === String(robloxId));
  }

  add({ robloxId, name, fromRank, fromRankName, toRank, toRankName, toRoleId, reason, by }) {
    if (this.items.some((x) => x.status === 'pending' && String(x.robloxId) === String(robloxId))) {
      throw new UserError(`There's already a promotion request waiting for ${name}.`);
    }
    const item = {
      id: crypto.randomBytes(5).toString('hex'),
      robloxId: Number(robloxId),
      name,
      fromRank,
      fromRankName,
      toRank,
      toRankName,
      toRoleId,
      reason: String(reason || '').slice(0, 500),
      by,
      created: Date.now(),
      status: 'pending',
    };
    this.items.push(item);
    this.save();
    return item;
  }

  decide(id, approve, by, note = '') {
    const item = this.get(id);
    if (!item) throw new UserError('That request no longer exists.');
    if (item.status !== 'pending') throw new UserError(`That request was already ${item.status}.`);
    item.status = approve ? 'approved' : 'denied';
    item.decidedBy = by;
    item.decidedAt = Date.now();
    item.note = String(note || '').slice(0, 300);
    this.save();
    return item;
  }

  /** Approval failed (e.g. Roblox refused): back to waiting. */
  reopen(id) {
    const item = this.get(id);
    if (item) {
      item.status = 'pending';
      delete item.decidedBy;
      delete item.decidedAt;
      this.save();
    }
  }
}

class TrainingStore {
  constructor(file = path.join(DATA_DIR, 'training.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.types = Array.isArray(saved.types) && saved.types.length ? saved.types : [...DEFAULT_TRAININGS];
    this.records = saved.records && typeof saved.records === 'object' ? saved.records : {}; // robloxId -> [{ training, at, by, note }]
    this.names = saved.names && typeof saved.names === 'object' ? saved.names : {}; // robloxId -> username
    this.requireToHost = typeof saved.requireToHost === 'string' ? saved.requireToHost : '';
  }

  save() {
    writeJson(this.file, { types: this.types, records: this.records, names: this.names, requireToHost: this.requireToHost });
  }

  setTypes(list) {
    const clean = [...new Set((Array.isArray(list) ? list : String(list || '').split('\n')).map((x) => String(x).trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
    if (!clean.length) throw new UserError('Add at least one training.');
    this.types = clean;
    if (this.requireToHost && !clean.includes(this.requireToHost)) this.requireToHost = '';
    this.save();
  }

  setRequireToHost(name) {
    const v = String(name || '');
    if (v && !this.types.includes(v)) throw new UserError('Pick one of your trainings.');
    this.requireToHost = v;
    this.save();
  }

  list(robloxId) {
    return [...(this.records[String(robloxId)] || [])].sort((a, b) => b.at - a.at);
  }

  has(robloxId, training) {
    return (this.records[String(robloxId)] || []).some((r) => r.training === training);
  }

  add(robloxId, name, training, by, note = '') {
    if (!this.types.includes(training)) throw new UserError('Pick one of your trainings.');
    const key = String(robloxId);
    const list = this.records[key] || (this.records[key] = []);
    if (list.some((r) => r.training === training)) throw new UserError(`${name} already has ${training}.`);
    list.push({ training, at: Date.now(), by, note: String(note || '').slice(0, 200) });
    this.names[key] = name;
    this.save();
  }

  remove(robloxId, training) {
    const key = String(robloxId);
    const before = (this.records[key] || []).length;
    this.records[key] = (this.records[key] || []).filter((r) => r.training !== training);
    if (!this.records[key].length) delete this.records[key];
    this.save();
    return before !== (this.records[key] || []).length;
  }

  /** Everyone with at least one record: [{ robloxId, name, trainings: [...] }] */
  everyone() {
    return Object.entries(this.records).map(([id, list]) => ({ robloxId: Number(id), name: this.names[id] || `User ${id}`, trainings: list.map((r) => r.training) })).sort((a, b) => a.name.localeCompare(b.name));
  }
}

/** Throws if hosting needs a training this person doesn't have. */
function checkCanHost(ctx, host) {
  const t = ctx.training;
  if (!t || !t.requireToHost || !host || typeof host !== 'object' || !host.id) return;
  if (!t.has(host.id, t.requireToHost)) throw new UserError(`${host.name} needs the "${t.requireToHost}" training before they can host. A manager can add it in Staff training.`);
}

module.exports = { PromotionStore, TrainingStore, checkCanHost, DEFAULT_TRAININGS };
