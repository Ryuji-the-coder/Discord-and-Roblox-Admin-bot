'use strict';

/**
 * Undo for rank changes, strikes, group bans and game bans.
 *  - Straight after a dashboard action: the "Undo" in the message, for 5 minutes (only the person who did it).
 *  - v50: from the Bot log, for 7 days, for actions done on the dashboard or with Discord commands
 *    (anyone with the matching permission). Saved in data/undo.json so a restart keeps them.
 */

const crypto = require('node:crypto');
const { readJson, writeJson } = require('../jsonFile');

const UNDO_MS = 5 * 60_000;
const LOG_UNDO_MS = 7 * 86_400_000;
const MAX = 500;
/** Which permission undoing each kind needs. */
const UNDO_PERM = { rank: 'ranks', groupban: 'groupban', gameban: 'gameban', strike: 'strikes' };
/** Which Bot log entries each kind belongs to (by the entry's "what" text). */
const MATCH = {
  rank: /promot|demot|rank/i,
  groupban: /ban/i,
  gameban: /game.*ban|banned from the game/i,
  strike: /strike/i,
};

class UndoStore {
  constructor(file = null) {
    this.file = file;
    this.items = new Map(); // id -> { account, kind, data, label, at, used? }
    if (file) {
      const saved = readJson(file, { items: [] });
      for (const it of Array.isArray(saved.items) ? saved.items : []) if (it && it.id) this.items.set(it.id, it);
    }
  }

  save() {
    if (!this.file) return;
    try { writeJson(this.file, { items: [...this.items.entries()].map(([id, x]) => ({ id, ...x })) }); } catch { /* never stop an action over this */ }
  }

  prune(now = Date.now()) {
    for (const [id, item] of this.items) if (now - item.at > LOG_UNDO_MS) this.items.delete(id);
    if (this.items.size > MAX) [...this.items.keys()].slice(0, this.items.size - MAX).forEach((id) => this.items.delete(id));
  }

  add(account, kind, data, label, now = Date.now()) {
    this.prune(now);
    const id = crypto.randomBytes(6).toString('hex');
    this.items.set(id, { account: String(account).toLowerCase(), kind, data, label, at: now });
    this.save();
    return id;
  }

  /** The newest undo this account made since `since`. */
  latest(account, since) {
    let found = null;
    for (const [id, item] of this.items) {
      if (!item.used && item.account === String(account).toLowerCase() && item.at >= since && (!found || item.at >= found.at)) found = { id, ...item };
    }
    return found;
  }

  /** The message's own "Undo" (5 minutes, the same person). */
  take(account, id, now = Date.now()) {
    const item = this.items.get(String(id));
    if (!item || item.used || item.account !== String(account).toLowerCase()) return null;
    if (now - item.at > UNDO_MS) return null;
    item.used = now;
    this.save();
    return item;
  }

  /** v50: the Bot log's "Undo" (7 days, anyone with the permission: the route checks that). */
  takeForLog(id, now = Date.now()) {
    const item = this.items.get(String(id));
    if (!item || item.used || now - item.at > LOG_UNDO_MS) return null;
    item.used = now;
    this.save();
    return item;
  }

  /** v50: the undo that belongs to this Bot log entry (same person and kind of action, within 30 seconds). */
  forLogEntry(entry) {
    const text = `${entry.action || ''}`;
    const target = `${entry.target || ''} ${entry.details || ''}`;
    let best = null;
    for (const [id, item] of this.items) {
      if (item.used || Math.abs(item.at - Number(entry.at)) > 30_000) continue;
      if (!MATCH[item.kind] || !MATCH[item.kind].test(text)) continue;
      if (item.kind === 'groupban' && /game/i.test(text)) continue;
      const d = item.data || {};
      if (!(d.userId && target.includes(String(d.userId))) && !(d.name && target.toLowerCase().includes(String(d.name).toLowerCase()))) continue;
      if (!best || Math.abs(item.at - entry.at) < Math.abs(best.at - entry.at)) best = { id, ...item };
    }
    return best;
  }
}

module.exports = { UndoStore, UNDO_MS, LOG_UNDO_MS, UNDO_PERM };
