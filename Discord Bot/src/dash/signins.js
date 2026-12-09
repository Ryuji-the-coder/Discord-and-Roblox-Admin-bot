'use strict';

/**
 * Sign-in log for the owner (data/signins.json): who signed in or out, when, on what device,
 * whether it was a new device, whether two-step login was used, and the IP address it came from
 * (v44, owner only). Entries are deleted after KEEP_DAYS days.
 */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const KEEP_DAYS = 90;
const KINDS = {
  in: 'Signed in',
  failed: "Couldn't sign in",
  out: 'Signed out',
  locked: 'Locked (not used)',
  ended: 'Signed out by someone else',
};

class SignInLog {
  constructor(file = path.join(DATA_DIR, 'signins.json')) {
    this.file = file;
    const saved = readJson(file, []);
    this.items = Array.isArray(saved) ? saved : [];
  }

  save() {
    const cut = Date.now() - KEEP_DAYS * 86_400_000;
    this.items = this.items.filter((x) => x.at >= cut).slice(-10_000);
    writeJson(this.file, this.items);
  }

  /** kind: in | failed | out | locked | ended */
  add(kind, who, { device = '', newDevice = false, twoStep = false, note = '', ip = '' } = {}, now = Date.now()) {
    if (!KINDS[kind]) return null;
    const item = { at: now, kind, who: String(who || '?').slice(0, 40), device: String(device || '').slice(0, 60), newDevice: Boolean(newDevice), twoStep: Boolean(twoStep), note: String(note || '').slice(0, 120) };
    if (ip && /^[0-9a-f.:]{3,45}$/i.test(String(ip))) item.ip = String(ip);
    this.items.push(item);
    this.save();
    return item;
  }

  /** Newest first, filtered. */
  list({ who = '', kind = '', from = 0, to = 0, limit = 300 } = {}) {
    const w = String(who).toLowerCase();
    const out = [];
    for (let i = this.items.length - 1; i >= 0 && out.length < limit; i -= 1) {
      const x = this.items[i];
      if (w && x.who.toLowerCase() !== w) continue;
      if (kind && x.kind !== kind) continue;
      if (from && x.at < from) continue;
      if (to && x.at > to) continue;
      out.push(x);
    }
    return out;
  }

  /** Last successful sign-in per account (lowercase name -> time). */
  lastIn() {
    const out = {};
    for (const x of this.items) if (x.kind === 'in') out[x.who.toLowerCase()] = x.at;
    return out;
  }
}

module.exports = { SignInLog, KINDS, KEEP_DAYS };
