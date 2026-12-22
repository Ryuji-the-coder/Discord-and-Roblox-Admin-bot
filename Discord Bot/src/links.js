'use strict';

/** Discord account <-> Roblox account links made with /verify, saved to data/links.json. */

const fs = require('node:fs');
const path = require('node:path');

class LinkStore {
  constructor(file) {
    this.file = file;
    this.data = {}; // { discordId: { robloxId, name, at } }
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`[data] Couldn't read ${file} (${err.message}). Starting with no linked accounts.`);
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = require('./jsonFile').tempFor(this.file);
    fs.writeFileSync(temp, JSON.stringify(this.data, null, 2));
    fs.renameSync(temp, this.file);
  }

  get(discordId) {
    return this.data[String(discordId)] || null;
  }

  /** The Discord ID linked to a Roblox user ID, or null. */
  findByRoblox(robloxId) {
    const hit = Object.entries(this.data).find(([, link]) => String(link.robloxId) === String(robloxId));
    return hit ? hit[0] : null;
  }

  set(discordId, { robloxId, name }) {
    this.data[String(discordId)] = { robloxId: String(robloxId), name, at: Date.now() };
    this.save();
  }

  remove(discordId) {
    const had = Boolean(this.data[String(discordId)]);
    delete this.data[String(discordId)];
    if (had) this.save();
    return had;
  }
}

module.exports = { LinkStore };
