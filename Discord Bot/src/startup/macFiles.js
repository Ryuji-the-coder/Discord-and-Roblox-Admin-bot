'use strict';

/**
 * v52: keeps "Start bot automatically.command" and "Stop automatic start.command" in the bot folder up
 * to date on a Mac. An update that's copied in by hand can miss them, or lose the permission they need
 * to open with a double-click. The bot puts its own version of them in place when it starts, and
 * keeps the old one in backups/old-start-files.
 */

const fs = require('node:fs');
const path = require('node:path');

const NAMES = ['Start bot automatically.command', 'Stop automatic start.command'];

/** Returns the names of the files it changed. Never throws. */
function refresh(botDir = path.join(__dirname, '..', '..'), { platform = process.platform, from = __dirname } = {}) {
  if (platform !== 'darwin') return [];
  const changed = [];
  for (const name of NAMES) {
    try {
      const target = path.join(botDir, name);
      const wanted = fs.readFileSync(path.join(from, name), 'utf8');
      if (!fs.existsSync(target)) continue; // taken out on purpose
      if (fs.readFileSync(target, 'utf8') !== wanted) {
        const old = path.join(botDir, 'backups', 'old-start-files');
        fs.mkdirSync(old, { recursive: true });
        fs.copyFileSync(target, path.join(old, name));
        // A new file swapped in whole: the old one may be open right now (it's what started the bot)
        const temp = `${target}.${process.pid}.tmp`;
        fs.writeFileSync(temp, wanted, { mode: 0o755 });
        fs.chmodSync(temp, 0o755);
        fs.renameSync(temp, target);
        changed.push(name);
      } else if (!(fs.statSync(target).mode & 0o100)) {
        fs.chmodSync(target, 0o755);
        changed.push(name);
      }
    } catch (err) {
      console.warn(`[start files] Couldn't update "${name}": ${err.message}`);
    }
  }
  return changed;
}

module.exports = { refresh, NAMES };
