'use strict';

/**
 * Phone notifications for the dashboard (web push). Works when the dashboard is
 * opened over https (your Tailscale address) and, on iPhone, added to the Home Screen.
 * Keys and subscriptions are saved in data/push.json.
 */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { UserError } = require('../errors');

// What people can be notified about, and the dashboard permission needed to get it.
const TOPICS = {
  tickets: { label: 'New tickets', perm: 'ranks' },
  leave: { label: 'Leave requests', perm: 'ranks' },
  applications: { label: 'Staff applications', perm: 'ranks' },
  promotions: { label: 'Promotion requests', perm: 'ranks' },
  appeals: { label: 'Ban appeals', perm: ['gameban', 'groupban', 'discordtools'] },
  approvals: { label: 'Actions waiting for your approval', perm: ['groupban', 'gameban', 'bulk', 'shutdown', 'ranks', 'groupkick'] },
  bugs: { label: 'Bug reports', perm: ['lists', 'discordtools'] },
  logins: { label: 'Logins from a new device (your account)', perm: null },
};

let webpush = null;
function lib() {
  if (!webpush) webpush = require('web-push');
  return webpush;
}

class PushStore {
  constructor(file = path.join(DATA_DIR, 'push.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.keys = saved.keys && saved.keys.publicKey ? saved.keys : null;
    this.subs = Array.isArray(saved.subs) ? saved.subs : []; // { account, endpoint, keys, topics, device, added }
    this.quiet = saved.quiet && typeof saved.quiet === 'object' ? saved.quiet : {}; // account -> { from: '22:00', to: '08:00' } (UK time)
  }

  save() {
    writeJson(this.file, { keys: this.keys, subs: this.subs, quiet: this.quiet });
  }

  publicKey() {
    if (!this.keys) {
      this.keys = lib().generateVAPIDKeys();
      this.save();
    }
    return this.keys.publicKey;
  }

  subscribe(account, sub, topics, device = '') {
    if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new UserError("This browser didn't give a notification address. Try again.");
    const wanted = (Array.isArray(topics) ? topics : Object.keys(TOPICS)).filter((t) => TOPICS[t]);
    this.subs = this.subs.filter((s) => s.endpoint !== sub.endpoint);
    this.subs.push({ account: String(account).toLowerCase(), endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, topics: wanted, device: String(device).slice(0, 60), added: Date.now() });
    this.subs = this.subs.slice(-200);
    this.save();
  }

  unsubscribe(endpoint) {
    const before = this.subs.length;
    this.subs = this.subs.filter((s) => s.endpoint !== endpoint);
    if (before !== this.subs.length) this.save();
  }

  forAccount(account) {
    return this.subs.filter((s) => s.account === String(account).toLowerCase());
  }

  setTopics(account, endpoint, topics) {
    const s = this.subs.find((x) => x.endpoint === endpoint && x.account === String(account).toLowerCase());
    if (!s) throw new UserError('Notifications are off on this device.');
    s.topics = (Array.isArray(topics) ? topics : []).filter((t) => TOPICS[t]);
    this.save();
  }

  forgetAccount(account) {
    this.subs = this.subs.filter((s) => s.account !== String(account).toLowerCase());
    this.save();
  }

  /**
   * Sends a notification to everyone who wants `topic` and is allowed it.
   * `allowed(accountName)` checks permission; `only` limits it to one account.
   */
  /** Quiet hours: no notifications between these UK times (empty = off). */
  setQuiet(account, from, to) {
    const ok = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
    const key = String(account).toLowerCase();
    if (!from && !to) delete this.quiet[key];
    else if (!ok(from) || !ok(to)) throw new UserError('Quiet hours look like 22:00 to 08:00.');
    else if (from === to) throw new UserError('Quiet hours need a different start and end time, like 22:00 to 08:00.');
    else this.quiet[key] = { from, to };
    this.save();
    return this.quiet[key] || null;
  }

  isQuiet(account, now = Date.now()) {
    const q = this.quiet[String(account).toLowerCase()];
    if (!q) return false;
    const t = new Date(now).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/^24/, '00');
    return q.from <= q.to ? t >= q.from && t < q.to : t >= q.from || t < q.to;
  }

  async notify(topic, { title, body, url = '/' }, { allowed = () => true, only = null } = {}) {
    if (!this.keys || !this.subs.length) return 0;
    const wp = lib();
    let sent = 0;
    const dead = [];
    for (const s of this.subs) {
      if (!s.topics.includes(topic)) continue;
      if (only && s.account !== String(only).toLowerCase()) continue;
      if (!allowed(s.account)) continue;
      if (!only && this.isQuiet(s.account)) continue; // quiet hours (a test still goes through)
      try {
        await wp.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url }), {
          vapidDetails: { subject: this.subject || 'mailto:admin-bot-dashboard@example.com', publicKey: this.keys.publicKey, privateKey: this.keys.privateKey },
          TTL: 6 * 3600,
          timeout: 10_000,
        });
        sent += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) dead.push(s.endpoint); // the phone turned them off
        else console.warn(`[notifications] Couldn't notify a device: ${err.message}`);
      }
    }
    if (dead.length) {
      this.subs = this.subs.filter((s) => !dead.includes(s.endpoint));
      this.save();
    }
    return sent;
  }
}

module.exports = { PushStore, TOPICS };
