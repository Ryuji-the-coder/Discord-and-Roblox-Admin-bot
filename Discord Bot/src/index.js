'use strict';

const major = Number(process.versions.node.split('.')[0]);
if (major < 18) {
  console.error(`This bot needs Node.js 18 or newer. You have ${process.versions.node}. Install the LTS version from https://nodejs.org`);
  process.exit(1);
}

const fs = require('node:fs');
const path = require('node:path');
const {
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  Partials,
  OAuth2Scopes,
  PermissionFlagsBits,
} = require('discord.js');

const { loadConfig, ConfigError } = require('./config');
const { RobloxClient, RobloxError } = require('./roblox');
const { OpenCloudClient } = require('./opencloud');
const { ListStore, DATA_DIR } = require('./listStore');
const { TempBanStore, liftExpiredTempBans } = require('./tempbans');
const { LinkStore } = require('./links');
const { ModeratorStore } = require('./moderators');
const { startDashboard } = require('./dashboard');
const { processRankClaims } = require('./rankclaims');
const { SessionLog, ScheduleStore, runDueSessions } = require('./sessions');
const { WatchList, TemplateStore } = require('./staffTools');
const { createInteractionHandler } = require('./handler');
const { ensureAddonStores, wantedIntents, startAddons } = require('./addons');

const BOT_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageNicknames, // role sync add-on
  PermissionFlagsBits.MentionEveryone, // so /announce can ping roles
  PermissionFlagsBits.ManageGuild, // invite tracker (reading invite links) and raid protection (verification level)
];

function loadCommands() {
  const commands = new Collection();
  const root = path.join(__dirname, 'commands');
  for (const folder of fs.readdirSync(root)) {
    const dir = path.join(root, folder);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_'))) {
      const command = require(path.join(dir, file));
      commands.set(command.data.name, command);
    }
  }
  return commands;
}

/**
 * Only one copy of the bot may run at once (e.g. the automatic start and a Terminal
 * window). The running copy's process ID is kept in data/bot.pid.
 */
/** Is that process ID still a running copy of this bot? (After a restart the number may belong to something else.) */
function isBotProcess(pid) {
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (err.code !== 'EPERM') return false;
  }
  try {
    const command = require('node:child_process').execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 3000 });
    return /node/i.test(command) && /index\.js|npm/i.test(command);
  } catch {
    return true; // can't tell: be safe
  }
}

function claimSingleInstance() {
  const pidFile = path.join(DATA_DIR, 'bot.pid');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // v52: "wx" only works if the file isn't there, so two copies starting at the same moment can't both get in
  for (let i = 0; ; i++) {
    try {
      fs.writeFileSync(pidFile, String(process.pid), { flag: 'wx' });
      break;
    } catch (err) {
      if (err.code !== 'EEXIST' || i >= 8) { fs.writeFileSync(pidFile, String(process.pid)); break; } // can't tell: carry on, as before
      let text = '';
      try { text = fs.readFileSync(pidFile, 'utf8'); } catch { continue; } // it has just gone: try again
      const other = Number(text);
      if (!text && i < 4) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); continue; } // another copy is writing it now
      if (other && other !== process.pid && isBotProcess(other)) {
        fail(`The bot is already running (process ${other}), maybe started automatically. Close this window, or double-click "Stop automatic start.command" first.`, { blame: false });
      }
      // Left by a copy that didn't stop cleanly. (Unless another copy replaced it while we were looking.)
      try { if (fs.readFileSync(pidFile, 'utf8') === text) fs.rmSync(pidFile, { force: true }); } catch { /* gone */ }
    }
  }
  const release = () => {
    try {
      if (Number(fs.readFileSync(pidFile, 'utf8')) === process.pid) fs.unlinkSync(pidFile);
    } catch {
      // already gone
    }
  };
  process.on('exit', release);
}

/** blame: false when it isn't the bot's own fault (so an update isn't undone because of it). */
function fail(message, { blame = true } = {}) {
  try { require('./big/restart').onFail(message, { blame, rollback: (name) => require('./big/ops').rollback(name) }); } catch { /* fine */ }
  console.error(`\nSTOPPED: ${message}\n`);
  process.exit(1);
}

/** Roblox being down or busy (as opposed to it saying no). */
const isOutage = (err) => err instanceof RobloxError && (!err.status || err.status === 429 || err.status >= 500);

/** Why Discord didn't let the bot in. No internet used to be reported as a wrong token. */
function failDiscord(err) {
  const badToken = err.code === 'TokenInvalid' || err.status === 401 || /invalid token/i.test(err.message);
  if (badToken) fail(`Discord rejected the bot token (${err.message}). Reset the token in the Discord Developer Portal and paste the new one into settings.txt.`);
  const down = err.status === 429 || err.status >= 500 || /ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|EPIPE|UND_ERR|AbortError|TimeoutError|timed? ?out|fetch failed|other side closed|socket|server response: (5\d\d|429)/i.test(`${err.code || ''} ${err.name || ''} ${err.message}`);
  fail(`Couldn't connect to Discord (${err.message}). Check the internet connection, then start the bot again (the automatic start tries again by itself).`, { blame: !down });
}

async function checkRobloxLogin(roblox, config) {
  let self;
  try {
    self = await roblox.getSelf();
  } catch (err) {
    fail(err instanceof RobloxError ? err.message : `Roblox login check failed: ${err.message}`, { blame: !isOutage(err) });
  }
  if (config.botAccountUserId && String(self.id) !== config.botAccountUserId) {
    fail(
      `The Roblox cookie belongs to "${self.name}" (ID ${self.id}), but settings.txt says the bot account is ID ${config.botAccountUserId}.\n` +
        'Copy the cookie while logged in as the BOT account. If you changed bot accounts, update BOT_ACCOUNT_USER_ID in settings.txt.',
    );
  }
  const standing = await roblox.getBotStanding().catch((err) => fail(err.message, { blame: !isOutage(err) }));
  if (standing.rank === 0) {
    fail(`The Roblox account "${self.name}" is not a member of group ${config.groupId}. Add it to the group and give it a staff rank.`);
  }
  console.log(`Roblox:  logged in as ${self.name} (ID ${self.id}), rank "${standing.roleName}" (${standing.rank}) in group ${config.groupId}`);
}

async function main() {
  // v49.1: if a new version keeps failing to start, put the previous one back
  require('./big/restart').onStart({ rollback: (name) => require('./big/ops').rollback(name) });
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    fail(err instanceof ConfigError ? err.message : err.stack);
  }
  for (const warning of config.warnings) console.warn(`Note: ${warning}`);
  claimSingleInstance();
  // v49: settings.txt and the data folder: readable by this account only
  const secrets = require('./features/secrets').protect();
  require('./jsonFile').cleanTemps(DATA_DIR); // v52: half-finished saves from a crash
  const refreshed = require('./startup/macFiles').refresh(); // v52: the two start and stop files, on a Mac
  if (refreshed.length) console.log(`Updated ${refreshed.join(' and ')}.`);
  if (secrets.settings === 'shared') console.warn("Note: settings.txt can be read by other accounts on this computer, and the bot couldn't change that. See START-HERE.md, Step 35.");

  const roblox = new RobloxClient({ cookie: config.cookie, groupId: config.groupId, apiKey: config.apiKey });
  await checkRobloxLogin(roblox, config);

  // Game commands: check the API key early so problems show up here, not in the middle of a ban.
  const cloud = new OpenCloudClient({ apiKey: config.apiKey, universeId: config.universeId });
  if (cloud.configured) {
    try {
      await cloud.request('GET', `/cloud/v2/universes/${config.universeId}/user-restrictions?maxPageSize=1`);
      console.log(`Game:    API key works for experience ${config.universeId}. The /game commands are on.`);
    } catch (err) {
      console.warn(`Game:    the /game commands will NOT work yet. ${err.message}`);
    }
  } else {
    console.log('Game:    the /game commands are off (ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID are not both filled in).');
  }

  const commands = loadCommands();
  const ctx = {
    config: { ...config }, // a copy that can change: roles and channels set on the dashboard are put into it
    roblox,
    cloud, // game commands (Open Cloud API key)
    warnings: new ListStore(path.join(DATA_DIR, 'warnings.json')), // Discord warnings (/warn)
    strikes: new ListStore(path.join(DATA_DIR, 'strikes.json')), // Roblox strikes (/strike)
    history: new ListStore(path.join(DATA_DIR, 'history.json'), { maxPerKey: 100 }), // Roblox actions (/history)
    tempBans: new TempBanStore(path.join(DATA_DIR, 'tempbans.json')), // /grouptempban timers
    links: new LinkStore(path.join(DATA_DIR, 'links.json')), // /verify: Discord <-> Roblox accounts
    moderators: new ModeratorStore(path.join(DATA_DIR, 'moderators.json')), // /addmoderator
    sessionLog: new SessionLog(path.join(DATA_DIR, 'session-log.json')), // shifts and training announced
    schedule: new ScheduleStore(path.join(DATA_DIR, 'scheduled-sessions.json')), // sessions booked on the dashboard
    watchlist: new WatchList(path.join(DATA_DIR, 'watchlist.json')), // dashboard watchlist
    templates: new TemplateStore(path.join(DATA_DIR, 'announcement-templates.json')), // saved announcements
  };
  ensureAddonStores(ctx); // add-ons switched on and off in the dashboard (data/addons.json)
  require('./hideDashboard').hideDashboardLabels(ctx); // older saved records said "(web dashboard)"

  // Welcome messages need Server Members Intent; ticket copies need Message Content Intent.
  // Both are switches in the Discord Developer Portal. If they're off, the bot starts without them.
  const want = wantedIntents(ctx.addons, ctx);
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildModeration]; // GuildModeration: Discord bans (ban sync add-on); no Developer Portal switch needed
  if (want.members) intents.push(GatewayIntentBits.GuildMembers);
  if (want.content) intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
  if (want.invites) intents.push(GatewayIntentBits.GuildInvites); // invite tracker (no Developer Portal switch needed)
  if (want.messages && !intents.includes(GatewayIntentBits.GuildMessages)) intents.push(GatewayIntentBits.GuildMessages); // sticky messages, chat levels
  if (want.reactions) intents.push(GatewayIntentBits.GuildMessageReactions); // starboard
  if (want.voice) intents.push(GatewayIntentBits.GuildVoiceStates); // voice logs
  if (want.dms) intents.push(GatewayIntentBits.DirectMessages); // modmail
  ctx.intents = { members: want.members, content: want.content };
  let client = new Client({ intents, allowedMentions: { parse: [] }, partials: [Partials.Message, Partials.Channel, Partials.Reaction] });

  // Only the commands for switched-on add-ons are shown in Discord (each server has its own add-ons).
  const { isOurServer, ourServerIds, addonsFor } = require('./servers');
  const visibleCommands = (guildId) => commands.filter((c) => !c.addon || require('./handler').addonOn(require('./servers').scopeCtx(ctx, guildId), c.addon));
  async function registerCommands(guild) {
    const list = visibleCommands(guild.id);
    await guild.commands.set(list.map((c) => require('./features/accessRules').commandJson(ctx, c)));
    const main = guild.id === config.serverId;
    console.log(`Discord: ${list.size} slash commands are ready in "${guild.name}".${main ? ' The bot is running. Leave this window open.' : ''}`);
    return list.size;
  }
  /** Updates the commands in every one of our servers (or just one). Servers switched off get none. */
  ctx.registerCommands = async (onlyGuildId = null) => {
    let count = 0;
    for (const guild of client.guilds.cache.values()) {
      if (onlyGuildId && guild.id !== String(onlyGuildId)) continue;
      if (isOurServer(ctx, guild.id)) {
        const n = await registerCommands(guild).catch((err) => console.error(`Couldn't set up the slash commands in "${guild.name}": ${err.message}`));
        if (guild.id === config.serverId) count = n || 0;
      } else if (onlyGuildId) {
        await guild.commands.set([]).catch(() => {}); // switched off: remove its commands
      }
    }
    return count;
  };

  // Once a minute: lift any temporary group bans whose time is up.
  let checkingTempBans = false;
  async function checkTempBans() {
    if (checkingTempBans) return;
    checkingTempBans = true;
    try {
      await liftExpiredTempBans(ctx, client);
    } catch (err) {
      console.error('Temporary-ban check failed:', err.message);
    } finally {
      checkingTempBans = false;
    }
  }

  /** Servers listed in EXTRA_SERVER_IDS are always switched on (v45). */
  function switchOnExtraServers(c) {
    for (const id of config.extraServerIds || []) {
      const g = c.guilds.cache.get(id);
      if (!g) {
        const invite = c.generateInvite({ scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands], permissions: BOT_PERMISSIONS, guild: id, disableGuildSelect: true });
        console.log(`\nThe bot isn't in the server ${id} (EXTRA_SERVER_IDS) yet. To add it, open this link and press Authorise:\n  ${invite}\n`);
        continue;
      }
      if (!ctx.servers.isEnabled(id)) {
        ctx.servers.setEnabled(id, true, g.name);
        console.log(`"${g.name}" is in EXTRA_SERVER_IDS, so it's switched on.`);
      } else if (ctx.servers.get(id).name !== g.name) {
        ctx.servers.setEnabled(id, true, g.name);
      }
    }
  }

  const wire = (cl) => {
  cl.once(Events.ClientReady, async (c) => {
    console.log(`Discord: logged in as ${c.user.tag}`);
    require('./big/restart').onReady(); // v49.1: an update that got this far has worked
    // v50: warn if a second copy of the bot runs from this folder, or iCloud syncs the folder
    require('./features/copies').watch(DATA_DIR, async (st) => {
      const C = require('./features/copies');
      if (st.others.length) console.warn(`WARNING: another copy of the bot is running from this folder: ${C.describe(st.others)}. Stop one of them.`);
      if (!ctx.config.logChannelId) return;
      const ch = await c.channels.fetch(ctx.config.logChannelId).catch(() => null);
      if (!ch || typeof ch.send !== 'function') return;
      const { EmbedBuilder } = require('discord.js');
      const { COLORS } = require('./util');
      const e = st.others.length
        ? new EmbedBuilder().setColor(COLORS.danger).setTitle('⚠️ Two copies of the bot are running').setDescription(`Another copy is running from the same bot folder: ${C.describe(st.others)}. Commands may be answered twice and saving can fail. Stop one of them.`)
        : null;
      if (e) {
        await ch.send({ embeds: [e] }).catch(() => {});
        await require('./features/botLog').afterPost(ctx.config.logChannelId, { embeds: [e] }).catch(() => {});
      }
    });
    require('./features/botLog').install(ctx, c); // v46: dashboard Bot log + copies to an "every log" channel
    checkTempBans();
    startDashboard(ctx, c);
    startAddons(ctx, c);
    // Rank Shop claims from the game: check every 30 seconds.
    if (cloud.configured) {
      let checkingClaims = false;
      const checkClaims = async () => {
        if (checkingClaims) return;
        checkingClaims = true;
        try {
          const n = await processRankClaims(ctx, c);
          if (n.done || n.failed) console.log(`Rank shop: ${n.done} promoted, ${n.failed} refused.`);
        } catch (err) {
          console.error('Rank claim check failed:', err.message);
        } finally {
          checkingClaims = false;
        }
      };
      checkClaims();
      setInterval(checkClaims, 30_000);
    }
    setInterval(checkTempBans, 60_000);
    // Sessions booked on the dashboard: announce them on time (checked every 30 seconds).
    let checkingSchedule = false;
    const checkSchedule = async () => {
      if (checkingSchedule) return;
      checkingSchedule = true;
      try {
        await runDueSessions(ctx, c);
      } catch (err) {
        console.error('Booked session check failed:', err.message);
      } finally {
        checkingSchedule = false;
      }
    };
    checkSchedule();
    setInterval(checkSchedule, 30_000);
    const guild = c.guilds.cache.get(config.serverId);
    if (!guild) {
      const invite = c.generateInvite({
        scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
        permissions: BOT_PERMISSIONS,
        guild: config.serverId,
        disableGuildSelect: true,
      });
      console.log('\nThe bot is not in your server yet. Open this link in a browser, then press Authorise:\n');
      console.log(`  ${invite}\n`);
      console.log('Leave this window open. The commands appear as soon as the bot joins.');
      return;
    }
    await registerCommands(guild).catch((err) => console.error(`Couldn't set up the slash commands: ${err.message}`));
    switchOnExtraServers(c);
    for (const id of ourServerIds(ctx)) {
      const other = id !== config.serverId ? c.guilds.cache.get(id) : null;
      if (other) await registerCommands(other).catch((err) => console.error(`Couldn't set up the slash commands in "${other.name}": ${err.message}`));
    }
  });

  cl.on(Events.GuildCreate, async (guild) => {
    if ((config.extraServerIds || []).includes(guild.id) && !ctx.servers.isEnabled(guild.id)) {
      ctx.servers.setEnabled(guild.id, true, guild.name);
      console.log(`"${guild.name}" is in EXTRA_SERVER_IDS, so it's switched on.`);
    }
    if (!isOurServer(ctx, guild.id)) {
      console.log(`Note: the bot was added to another server ("${guild.name}"). To use it there, switch it on in the dashboard (Add-ons > Discord servers).`);
      return;
    }
    await registerCommands(guild).catch((err) => console.error(`Couldn't set up the slash commands: ${err.message}`));
  });

  cl.on(Events.InteractionCreate, createInteractionHandler({ config, commands, ctx }));

  cl.on(Events.Error, (err) => console.error('Discord connection error:', err.message));
  };
  wire(client);
  process.on('unhandledRejection', (err) => console.error('Unexpected error:', err));
  const stop = () => {
    console.log('\nStopping the bot.');
    client.destroy();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop); // the automatic start stopping it

  try {
    await client.login(config.token);
  } catch (err) {
    if (/disallowed intents/i.test(err.message) && intents.length > 2) {
      const which = [want.members ? 'Server Members Intent (welcome messages / new account warnings / invite tracker / raid protection / booster perks)' : null, want.content ? 'Message Content Intent (ticket copies / scam link blocker)' : null].filter(Boolean).join(' and ');
      console.warn(`\nNote: turn on ${which} in the Discord Developer Portal (your app > Bot > Privileged Gateway Intents), then restart the bot. Starting without them for now.\n`);
      ctx.intents = { members: false, content: false };
      client.destroy();
      client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildModeration, ...(want.invites ? [GatewayIntentBits.GuildInvites] : []), ...(want.messages ? [GatewayIntentBits.GuildMessages] : []), ...(want.reactions ? [GatewayIntentBits.GuildMessageReactions] : []), ...(want.voice ? [GatewayIntentBits.GuildVoiceStates] : []), ...(want.dms ? [GatewayIntentBits.DirectMessages] : [])], allowedMentions: { parse: [] }, partials: [Partials.Message, Partials.Channel, Partials.Reaction] });
      wire(client);
      try {
        await client.login(config.token);
      } catch (err2) {
        failDiscord(err2);
      }
      return;
    }
    failDiscord(err);
  }
}

if (require.main === module) main();

module.exports = { loadCommands, BOT_PERMISSIONS };
