'use strict';

/**
 * v46 Bot log: one record of everything the bot posts to a log channel, whichever server
 * or dashboard it came from (bans, kicks, ranks, shift and training claims, game actions,
 * lockdowns and more). Shown on the dashboard's "Bot log" page.
 *
 * It also copies every log entry to the log channel of any server that has
 * "Copy every log here" switched on (e.g. an HR server), so that channel sees the lot.
 *
 * Hooked in from util.postLog (the normal log entries) and staffplus/common.post
 * (alerts that add-ons post straight into a log channel). Never throws.
 */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

const DAY = 86_400_000;
const KEEP_DAYS = 180;
const KEEP_MAX = 20_000;

/** What kind of thing an entry is, from its title (for the filter). */
const KINDS = {
  moderation: 'Bans, kicks, warnings and strikes',
  ranks: 'Ranks and the group',
  sessions: 'Shifts and training',
  game: 'In the game',
  discord: 'Discord channels and members',
  other: 'Everything else',
};
function kindOf(action) {
  const a = String(action || '').toLowerCase();
  if (/shift|training|session|claim|host|conclude/.test(a)) return 'sessions';
  if (/\bban|unban|kick|warn|strike|timed? ?out|blacklist|appeal|exile|case/.test(a)) return 'moderation';
  if (/game|server|in-game|shutdown|points|double/.test(a)) return 'game';
  if (/rank|promot|demot|group|join request|shout|verify|link/.test(a)) return 'ranks';
  if (/discord|channel|lock|slowmode|purge|message|raid|role|ticket|dm/.test(a)) return 'discord';
  return 'other';
}

/** Discord formatting to plain text: <@123> (Name) -> Name, **x** -> x, links -> their text. */
function plain(text, max = 600) {
  return String(text == null ? '' : text)
    .replace(/<@!?(\d+)>\s*\(([^)]+)\)/g, '$2')
    .replace(/<@!?(\d+)>/g, 'a Discord member')
    .replace(/<@&(\d+)>/g, 'a role')
    .replace(/<#(\d+)>/g, 'a channel')
    .replace(/<t:(\d+)(?::[a-zA-Z])?>/g, (m, s) => new Date(Number(s) * 1000).toISOString().slice(0, 16).replace('T', ' '))
    .replace(/\[([^\]]+)\]\((?:https?:\/\/[^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([*_`~|])/g, '$1')
    .trim()
    .slice(0, max);
}

class BotLogStore {
  constructor(file = path.join(DATA_DIR, 'bot-log.json')) {
    this.file = file;
    const saved = readJson(file, { items: [] });
    this.items = saved && Array.isArray(saved.items) ? saved.items : [];
    this.seq = saved && Number.isInteger(saved.seq) ? saved.seq : this.items.reduce((m, x) => Math.max(m, x.id || 0), 0);
    this.timer = null;
  }

  add(entry, now = Date.now()) {
    this.seq += 1;
    const item = { id: this.seq, at: now, ...entry };
    this.items.push(item);
    const from = now - KEEP_DAYS * DAY;
    if (this.items.length > KEEP_MAX || (this.items[0] && this.items[0].at < from)) {
      this.items = this.items.filter((x) => x.at >= from).slice(-KEEP_MAX);
    }
    this.saveSoon();
    return item;
  }

  /** Saves at most once a second (busy moments write lots of entries). */
  saveSoon() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.save();
    }, 1000);
    if (this.timer.unref) this.timer.unref();
  }

  save() {
    writeJson(this.file, { seq: this.seq, items: this.items });
  }

  /** Newest first. p: server, kind, who, q, from/to (YYYY-MM-DD), before (id), after (id), limit. */
  list(p = {}) {
    const q = String(p.q || '').toLowerCase().trim();
    const words = q ? q.split(/\s+/).slice(0, 6) : [];
    const who = String(p.who || '').toLowerCase().trim();
    const day = (s, end) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? Date.parse(`${s}T00:00:00Z`) + (end ? DAY : 0) : null);
    const from = day(p.from, false);
    const to = day(p.to, true);
    const before = Number(p.before) || Infinity;
    const after = Number(p.after) || 0;
    const limit = Math.min(500, Math.max(1, Number(p.limit) || 100));
    const out = [];
    let total = 0;
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const x = this.items[i];
      if (x.id >= before || x.id <= after) continue;
      if (p.server && x.server !== String(p.server)) continue;
      if (p.kind && KINDS[p.kind] && x.kind !== p.kind) continue;
      if (from !== null && x.at < from) continue;
      if (to !== null && x.at >= to) continue;
      if (who && !String(x.by || '').toLowerCase().includes(who)) continue;
      if (words.length) {
        const text = `${x.action} ${x.target} ${x.by} ${x.reason} ${x.details} ${x.serverName} ${x.case ? `#${x.case}` : ''}`.toLowerCase();
        if (!words.every((w) => text.includes(w))) continue;
      }
      total += 1;
      if (out.length < limit) out.push(x);
    }
    return { items: out, total, more: total > out.length };
  }
}

// ---------------------------------------------------------------- wiring

let root = null; // the bot's main ctx
let client = null;

function install(rootCtx, discordClient) {
  root = rootCtx;
  client = discordClient;
  if (!root.botLog) root.botLog = new BotLogStore();
  const log = root.botLog;
  process.once('exit', () => { if (log.timer) { try { log.save(); } catch { /* stopping anyway */ } } }); // v52: keep the last second too
  // v48: the in-game admin panel posts to a log channel with a webhook. With the "In-game panel
  // actions in the Bot log" add-on on (needs Message Content Intent), those go in the Bot log and the "every log" copies too.
  if (client && typeof client.on === 'function' && !client.__gamePanelWatch) {
    client.__gamePanelWatch = true;
    client.on('messageCreate', (message) => {
      try {
        if (!message || !message.webhookId || !Array.isArray(message.embeds) || !message.embeds.length) return;
        if (!logChannels().has(String(message.channelId))) return;
        const on = (root.addons && root.addons.enabled('gamepanellog')) || (root.servers && root.servers.enabledIds().some((id) => { try { return require('../servers').scopeCtx(root, id).addons.enabled('gamepanellog'); } catch { return false; } }));
        if (!on) return;
        const games = message.embeds.filter((e) => /^In-game panel:/i.test(String((e.data || e).title || '')));
        if (games.length) afterPost(message.channelId, { embeds: games }).catch(() => {});
      } catch {
        // never stop the bot over a log copy
      }
    });
  }
}

const store = () => (root ? (root.botLog = root.botLog || new BotLogStore()) : null);

function serverName(id) {
  if (!id) return '';
  const g = client && client.guilds && client.guilds.cache ? client.guilds.cache.get(String(id)) : null;
  if (g) return g.name;
  const s = root && root.servers ? root.servers.get(id) : null;
  return (s && s.name) || (root && String(id) === String(root.config.serverId) ? 'Main server' : `Server ${id}`);
}

/** Each server's own log channel: Map(channelId -> serverId). */
function logChannels() {
  const map = new Map();
  if (!root) return map;
  const mainId = String(root.config.serverId);
  if (root.config.logChannelId) map.set(String(root.config.logChannelId), mainId);
  if (root.servers) {
    for (const id of root.servers.enabledIds()) {
      const s = root.servers.get(id);
      if (s.logChannelId && !map.has(s.logChannelId)) map.set(String(s.logChannelId), String(id));
    }
  }
  return map;
}

/** Log channels that want a copy of every server's logs (not counting the one it was sent to). */
function copyTargets(sentTo) {
  if (!root || !root.servers) return [];
  const out = [];
  for (const id of root.servers.enabledIds()) {
    const s = root.servers.get(id);
    if (s.copyAllLogs && s.logChannelId && String(s.logChannelId) !== String(sentTo) && !out.includes(s.logChannelId)) out.push(String(s.logChannelId));
  }
  return out;
}

/** The parts of a log embed we keep. */
function fromEmbed(e) {
  const d = e && (e.data || e) ? (e.data || e) : {};
  const field = (name) => {
    const f = (d.fields || []).find((x) => String(x.name).toLowerCase() === name);
    return f ? f.value : '';
  };
  const other = (d.fields || []).filter((x) => !['target', 'by', 'reason', 'details', 'server'].includes(String(x.name).toLowerCase())).map((x) => `${x.name}: ${x.value}`).join(' · ');
  const footer = d.footer && d.footer.text ? String(d.footer.text) : '';
  const caseNo = /Case #(\d+)/.exec(footer);
  return {
    action: plain(d.title || (d.author && d.author.name) || '', 160) || plain(d.description || '', 160) || 'Log entry',
    target: plain(field('target'), 300),
    by: plain(field('by'), 160),
    reason: plain(field('reason'), 500),
    details: plain([field('details'), other, d.title && d.description ? d.description : ''].filter(Boolean).join(' · '), 900),
    case: caseNo ? Number(caseNo[1]) : null,
    color: Number.isInteger(d.color) ? d.color : null,
  };
}

/** Saves one log entry for the dashboard. */
function record(serverId, embedOrText) {
  try {
    const s = store();
    if (!s) return null;
    const e = typeof embedOrText === 'string' ? { action: plain(embedOrText, 160), target: '', by: '', reason: '', details: '', case: null, color: null } : fromEmbed(embedOrText);
    return s.add({ ...e, kind: kindOf(e.action), server: String(serverId || (root && root.config.serverId) || ''), serverName: serverName(serverId || (root && root.config.serverId)) });
  } catch (err) {
    console.warn(`[bot log] couldn't save an entry: ${err.message}`);
    return null;
  }
}

/** A copy for another server's log channel says where it came from. */
function withServerNote(embed, fromServerId) {
  try {
    const { EmbedBuilder } = require('discord.js');
    const copy = EmbedBuilder.from(embed);
    const name = serverName(fromServerId);
    if (name) copy.addFields({ name: 'Server', value: name, inline: true });
    return copy;
  } catch {
    return embed;
  }
}

async function sendCopies(embeds, fromServerId, sentTo) {
  if (!client || !client.channels) return;
  for (const id of copyTargets(sentTo)) {
    if (logChannels().get(id) === String(fromServerId)) continue; // that server's own channel already has it
    try {
      const ch = await client.channels.fetch(id);
      if (ch && typeof ch.send === 'function') await ch.send({ embeds: embeds.map((e) => withServerNote(e, fromServerId)), allowedMentions: { parse: [] } });
    } catch (err) {
      console.warn(`[log] Couldn't copy to the log channel (${id}): ${err.message}`);
    }
  }
}

/** util.postLog: an entry went (or would have gone) to config's log channel. */
async function afterLog(config, embed) {
  if (!root) return;
  const serverId = String((config && config.serverId) || root.config.serverId);
  record(serverId, embed);
  await sendCopies([embed], serverId, config && config.logChannelId);
}

/** staffplus/common.post: anything posted straight into one of the log channels. */
async function afterPost(channelId, payload) {
  if (!root || !channelId) return;
  const serverId = logChannels().get(String(channelId));
  if (!serverId) return; // not a log channel
  try {
    require('../handler').markLogged(); // a command that posts its own alert here doesn't need another entry
  } catch {
    // not inside a command
  }
  const embeds = payload && Array.isArray(payload.embeds) ? payload.embeds : [];
  if (embeds.length) for (const e of embeds) record(serverId, e);
  else if (payload && payload.content) record(serverId, payload.content);
  if (embeds.length) await sendCopies(embeds, serverId, channelId);
}

module.exports = { BotLogStore, KINDS, kindOf, plain, install, record, afterLog, afterPost, logChannels, copyTargets, fromEmbed };
