// Shared helpers for the automatic tests. No real IDs, tokens or cookies are used anywhere.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const tmpDir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `bot-test-${name}-`));

/** The blank settings file that comes with the bot (settings.txt, or settings-template.txt on GitHub). */
function settingsTemplate() {
  for (const name of ['settings-template.txt', 'settings.txt']) {
    const file = path.join(ROOT, name);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  }
  throw new Error('No settings.txt or settings-template.txt next to package.json');
}

/** A settings file with made-up values in the lines the bot needs. */
function fakeSettings(extra = {}) {
  const values = {
    DISCORD_TOKEN: 'aaa.bbb.ccc',
    DISCORD_SERVER_ID: '100000000000000001',
    ROBLOX_COOKIE: '_|WARNING:-test-cookie',
    ROBLOX_GROUP_ID: '1000',
    ...extra,
  };
  let text = settingsTemplate();
  for (const [key, value] of Object.entries(values)) {
    const re = new RegExp(`^${key}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, `${key}=${value}`) : `${text}\n${key}=${value}\n`;
  }
  const file = path.join(tmpDir('settings'), 'settings.txt');
  fs.writeFileSync(file, text);
  return file;
}

module.exports = { ROOT, SRC, tmpDir, settingsTemplate, fakeSettings };
