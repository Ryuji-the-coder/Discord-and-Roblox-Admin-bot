'use strict';

/**
 * Small staff tools for the dashboard:
 *  - WatchList: Roblox players staff want to keep an eye on (data/watchlist.json).
 *  - TemplateStore: saved announcement messages anyone with the announce
 *    permission can reuse (data/announcement-templates.json).
 */

const crypto = require('node:crypto');
const path = require('node:path');

const { UserError } = require('./errors');
const { DATA_DIR } = require('./listStore');
const { readJson, writeJson } = require('./jsonFile');

class WatchList {
  constructor(file = path.join(DATA_DIR, 'watchlist.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.data = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  save() {
    writeJson(this.file, this.data);
  }

  get(userId) {
    return this.data[String(userId)] || null;
  }

  has(userId) {
    return Boolean(this.data[String(userId)]);
  }

  add(userId, { name, reason, by }) {
    this.data[String(userId)] = { name: String(name), reason: String(reason || '').slice(0, 300), by: String(by || ''), at: Date.now() };
    this.save();
  }

  remove(userId) {
    const had = this.has(userId);
    delete this.data[String(userId)];
    if (had) this.save();
    return had;
  }

  /** Newest first. */
  list() {
    return Object.entries(this.data)
      .map(([userId, e]) => ({ userId, ...e }))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  }

  get size() {
    return Object.keys(this.data).length;
  }
}

const MAX_TEMPLATES = 40;

class TemplateStore {
  constructor(file = path.join(DATA_DIR, 'announcement-templates.json')) {
    this.file = file;
    const saved = readJson(file, []);
    this.items = Array.isArray(saved) ? saved.filter((t) => t && t.id && t.text) : [];
  }

  save() {
    writeJson(this.file, this.items);
  }

  list() {
    return [...this.items].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  add({ name, title, text, by }) {
    const cleanName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const cleanText = String(text || '').trim().slice(0, 1800);
    if (!cleanName) throw new UserError('Give the saved message a name.');
    if (!cleanText) throw new UserError('Type the message you want to save first.');
    const existing = this.items.find((t) => t.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      // Same name: update it
      Object.assign(existing, { title: String(title || '').trim().slice(0, 200), text: cleanText, by: String(by || ''), at: Date.now() });
      this.save();
      return { template: existing, updated: true };
    }
    if (this.items.length >= MAX_TEMPLATES) throw new UserError(`You can save up to ${MAX_TEMPLATES} messages. Delete one first.`);
    const template = { id: crypto.randomBytes(6).toString('hex'), name: cleanName, title: String(title || '').trim().slice(0, 200), text: cleanText, by: String(by || ''), at: Date.now() };
    this.items.push(template);
    this.save();
    return { template, updated: false };
  }

  remove(id) {
    const i = this.items.findIndex((t) => t.id === String(id));
    if (i === -1) return null;
    const [gone] = this.items.splice(i, 1);
    this.save();
    return gone;
  }
}

module.exports = { WatchList, TemplateStore, MAX_TEMPLATES };
