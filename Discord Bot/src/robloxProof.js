'use strict';

/**
 * Proving someone owns a Roblox account: they paste a one-time code into the
 * About section of their Roblox profile, and the bot reads it back.
 * Used by /verify in Discord and by My account on the dashboard.
 */

const crypto = require('node:crypto');

const WORDS = ['coffee', 'dungeon', 'muffin', 'latte', 'dragon', 'waffle', 'cookie', 'castle', 'mocha', 'goblin', 'scone', 'torch'];

function makeCode() {
  const pick = () => WORDS[crypto.randomInt(WORDS.length)];
  return `${pick()} ${pick()} ${pick()} ${crypto.randomInt(100, 1000)}`;
}

/** Is the code in that Roblox user's About right now? */
async function codeIsInProfile(ctx, robloxId, code) {
  const profile = await ctx.roblox.getUserById(robloxId);
  const about = String((profile && profile.description) || '').toLowerCase().replace(/\s+/g, ' ');
  return about.includes(String(code).toLowerCase());
}

module.exports = { makeCode, codeIsInProfile };
