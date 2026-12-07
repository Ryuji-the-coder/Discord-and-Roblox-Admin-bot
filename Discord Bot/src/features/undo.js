'use strict';

/**
 * Undo for a few minutes after a dashboard action: rank changes, strikes,
 * group bans and game bans. Kept in memory only (a restart forgets them).
 */

const crypto = require('node:crypto');

const UNDO_MS = 5 * 60_000;

class UndoStore {
  constructor() {
    this.items = new Map(); // id -> { account, kind, data, label, at }
  }

  add(account, kind, data, label, now = Date.now()) {
    for (const [id, item] of this.items) if (now - item.at > UNDO_MS) this.items.delete(id);
    const id = crypto.randomBytes(6).toString('hex');
    this.items.set(id, { account: String(account).toLowerCase(), kind, data, label, at: now });
    return id;
  }

  /** The newest undo this account made since `since`. */
  latest(account, since) {
    let found = null;
    for (const [id, item] of this.items) {
      if (item.account === String(account).toLowerCase() && item.at >= since && (!found || item.at >= found.at)) found = { id, ...item };
    }
    return found;
  }

  take(account, id, now = Date.now()) {
    const item = this.items.get(String(id));
    if (!item || item.account !== String(account).toLowerCase()) return null;
    this.items.delete(String(id));
    if (now - item.at > UNDO_MS) return null;
    return item;
  }
}

module.exports = { UndoStore, UNDO_MS };
