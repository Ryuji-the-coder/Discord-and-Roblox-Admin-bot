'use strict';

/**
 * What a message sent through the bot (/dm, or the Players page) says about who sent it.
 *
 * v52.3: it names the person: "Message from <their Roblox username>" once they've verified, or
 * their Discord username (or staff account name) until then. The owner's messages have no title:
 * the person just gets the message. Staff can still set their own title on the Players page.
 */

const path = require('node:path');
const { escapeMarkdown } = require('discord.js');
const { DATA_DIR } = require('./listStore');
const { readJson, writeJson } = require('./jsonFile');
const { UserError } = require('./errors');

const DEFAULT_TITLE = 'Message from {me}';
const OLD_DEFAULT = 'Message from the staff team'; // before v52.3 (a page left open may still send it)
const FILE = path.join(DATA_DIR, 'dm-titles.json');

let saved = null;
const load = () => (saved || (saved = readJson(FILE, {}) || {}));
const tidy = (title) => String(title || '').replace(/\s+/g, ' ').trim();
const isDefault = (title) => !tidy(title) || [DEFAULT_TITLE, OLD_DEFAULT].some((t) => t.toLowerCase() === tidy(title).toLowerCase());

/** The title this account last used, or '' for the usual one. */
function savedTitle(accountName) {
  const title = load()[String(accountName).toLowerCase()];
  return typeof title === 'string' && tidy(title).toLowerCase() !== OLD_DEFAULT.toLowerCase() ? title : '';
}

/** Remembers a title. The owner's usual one is no title, so "Message from {me}" is remembered for them. */
function saveTitle(accountName, title, { owner = false } = {}) {
  const all = load();
  const key = String(accountName).toLowerCase();
  const t = tidy(title);
  if (owner ? !t || t.toLowerCase() === OLD_DEFAULT.toLowerCase() : isDefault(t)) delete all[key];
  else all[key] = t;
  writeJson(FILE, all);
}

/**
 * Fills in the title: {me} = you (your Roblox name, or your account name), {player} = who it goes to,
 * {date} = today's date (UK). Max 200 characters.
 */
function fillTitle(template, { me, player, now = Date.now() }) {
  const raw = tidy(template) || DEFAULT_TITLE;
  if (raw.length > 120) throw new UserError('Keep the title to 120 characters or fewer.');
  const unknown = (raw.match(/\{[^}]*\}/g) || []).filter((t) => !/^\{(me|player|date)\}$/i.test(t));
  if (unknown.length) throw new UserError(`The title has ${unknown[0]}, which isn't one of {me}, {player} or {date}.`);
  const date = new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  // One pass, with functions: a name is only ever used as it is
  const words = { me: String(me), player: String(player), date };
  return raw.replace(/\{(me|player|date)\}/gi, (_, key) => words[key.toLowerCase()]).slice(0, 200);
}

/**
 * A message sent from the Players page. Returns { title, footer, plain }:
 * title (null = none) and footer (null = none) for the DM, and plain = the title for the staff log.
 */
function forAccount(ctx, account, template, player, now = Date.now()) {
  const link = !account.roblox && account.discordId && ctx.links ? ctx.links.get(account.discordId) : null;
  const me = account.roblox ? account.roblox.name : link ? link.name : account.name;
  const t = tidy(template);
  if (account.owner && (!t || t.toLowerCase() === OLD_DEFAULT.toLowerCase())) return { title: null, footer: null, plain: '' };
  const use = isDefault(t) ? DEFAULT_TITLE : t;
  return {
    title: fillTitle(use, { me: escapeMarkdown(String(me)), player: escapeMarkdown(String(player)), now }),
    // Their own title without their name in it: it still says who sent it, in small text at the bottom
    footer: account.owner || /\{me\}/i.test(use) ? null : `Sent by ${me}`,
    plain: fillTitle(use, { me, player, now }),
  };
}

/** Is this Discord user the owner: of the server, of the bot, or the Discord account linked to the owner account? */
async function isOwnerOnDiscord(interaction, ctx) {
  const id = String(interaction.user.id);
  if (interaction.guild && String(interaction.guild.ownerId) === id) return true;
  const root = ctx.rootCtx || ctx;
  if (typeof root.ownerDiscordId === 'function' && String(root.ownerDiscordId() || '') === id) return true;
  const app = interaction.client && interaction.client.application;
  if (!app) return false;
  if (!app.owner && typeof app.fetch === 'function') await app.fetch().catch(() => null); // asked once, then remembered
  const owner = app.owner;
  if (!owner) return false;
  return String(owner.ownerId || owner.id) === id; // a developer team has an owner of its own
}

/** A message sent with /dm. Returns { title, name, verified, owner }: title is null for the owner. */
async function forDiscord(interaction, ctx) {
  const link = ctx.links ? ctx.links.get(interaction.user.id) : null;
  const name = link ? String(link.name) : String(interaction.user.username || interaction.user.tag);
  if (await isOwnerOnDiscord(interaction, ctx)) return { title: null, name, verified: Boolean(link), owner: true };
  return { title: `Message from ${escapeMarkdown(name)}`, name, verified: Boolean(link), owner: false };
}

module.exports = { DEFAULT_TITLE, OLD_DEFAULT, savedTitle, saveTitle, fillTitle, forAccount, forDiscord, isOwnerOnDiscord };
