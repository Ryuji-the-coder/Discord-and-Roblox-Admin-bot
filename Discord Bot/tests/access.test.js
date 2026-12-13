const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const { Collection, PermissionsBitField, SlashCommandBuilder } = require('discord.js');
const { DashboardUsers } = require(path.join(SRC, 'dashboardUsers.js'));
const { LinkStore } = require(path.join(SRC, 'links.js'));
const AR = require(path.join(SRC, 'features', 'accessRules.js'));
const { createInteractionHandler } = require(path.join(SRC, 'handler.js'));

const MAIN = '100000000000000001';
const MODROLE = '111111111111111111';
const tmp = tmpDir('access');
const users = new DashboardUsers(path.join(tmp, 'u.json'), { ownerName: 'Owner', ownerPassword: 'owner-password-1' });
users.add('jake', 'jake-password-1', ['announce', 'gamekick'], 'Owner', null, '500000000000000001');
users.add('amy', 'amy-password-11', ['discordmod'], 'Owner', { id: 77, name: 'AmyRbx', verified: true }, null);
users.add('vee', 'vee-password-11', [], 'Owner', null, '500000000000000004', { viewOnly: true });
const links = new LinkStore(path.join(tmp, 'l.json'));
links.set('500000000000000002', { robloxId: 77, name: 'AmyRbx' });
const ctx = { config: { serverId: MAIN, groupModRoleIds: [MODROLE], rankingRoleIds: [], hostRoleIds: [], logChannelId: '' }, dashUsers: users, links, accessRules: new AR.AccessRules(path.join(tmp, 'r.json')) };

const ran = [];
const mk = (name, access) => [name, { access, data: new SlashCommandBuilder().setName(name).setDescription('x'), execute: async (i) => { ran.push(name); await i.reply({ content: 'done' }); } }];
const handler = createInteractionHandler({ config: ctx.config, commands: new Collection([mk('announce', 'groupmod'), mk('gamekick', 'groupmod'), mk('ban', 'discord'), mk('servers', 'host'), mk('gameban', 'groupmod')]), ctx });
async function run(name, userId, roles = []) {
  ran.length = 0;
  const out = [];
  await handler({
    commandName: name, guildId: MAIN, client: {}, user: { id: userId, tag: 'x' },
    member: { roles: { cache: { hasAny: (...ids) => ids.some((x) => roles.includes(x)) } } }, memberPermissions: new PermissionsBitField(0n),
    isChatInputCommand: () => true, isAutocomplete: () => false, isButton: () => false, isModalSubmit: () => false, isMessageContextMenuCommand: () => false, inCachedGuild: () => true,
    options: { getSubcommand: () => null, getSubcommandGroup: () => null, data: [] },
    reply: async (p) => out.push(p), deferReply: async () => {}, editReply: async (p) => out.push(p),
  });
  return { ran: ran.length > 0, msg: out[0] && out[0].content };
}
const JAKE = '500000000000000001'; const AMY = '500000000000000002'; const BOB = '500000000000000003'; const VEE = '500000000000000004';

test('switch off: roles decide, as before', async () => {
  assert.equal((await run('announce', JAKE)).ran, false);
  assert.equal((await run('announce', BOB, [MODROLE])).ran, true);
});

test('switch on: linked accounts follow their tick-boxes', async () => {
  ctx.accessRules.set({ discordFollowsTicks: true });
  assert.equal((await run('announce', JAKE)).ran, true);
  assert.equal((await run('gamekick', JAKE)).ran, true);
  const r = await run('gameban', JAKE, [MODROLE]);
  assert.equal(r.ran, false, 'not ticked = not allowed, even with the role');
  assert.ok(!/dashboard/i.test(r.msg), 'the Discord message never mentions the dashboard');
  assert.equal((await run('servers', JAKE)).ran, false, 'commands without a tick-box still use roles');
  assert.equal((await run('ban', AMY)).ran, true, 'linked through the Roblox account');
  assert.equal((await run('gameban', BOB, [MODROLE])).ran, true, 'unlinked members use roles');
  assert.match((await run('announce', VEE, [MODROLE])).msg, /view only/);
});

test('a Discord account can only be linked to one staff account', () => {
  assert.throws(() => users.setDiscord('amy', VEE), /already linked/);
  assert.throws(() => users.setDiscord('Owner', '500000000000000008'), /owner/i);
});

test('show Discord commands to everyone: the bot checks the Discord permission itself', async () => {
  const { PermissionFlagsBits } = require('discord.js');
  const ban = { access: 'discord', data: new SlashCommandBuilder().setName('ban').setDescription('x').setDefaultMemberPermissions(PermissionFlagsBits.BanMembers), execute: async (i) => { ran.push('ban'); await i.reply({ content: 'done' }); } };
  const h2 = createInteractionHandler({ config: ctx.config, commands: new Collection([['ban', ban]]), ctx });
  const go = async (userId, perms) => {
    ran.length = 0; const out = [];
    await h2({ commandName: 'ban', guildId: MAIN, client: {}, user: { id: userId, tag: 'x' }, member: { roles: { cache: { hasAny: () => false } } }, memberPermissions: new PermissionsBitField(perms),
      isChatInputCommand: () => true, isAutocomplete: () => false, isButton: () => false, isModalSubmit: () => false, isMessageContextMenuCommand: () => false, inCachedGuild: () => true,
      options: { getSubcommand: () => null, getSubcommandGroup: () => null, data: [] }, reply: async (p) => out.push(p), deferReply: async () => {}, editReply: async (p) => out.push(p) });
    return { ran: ran.length > 0, msg: out[0] && out[0].content };
  };
  ctx.accessRules.set({ discordFollowsTicks: true, showDiscordCommands: true });
  assert.equal((await go(BOB, 0n)).ran, false, 'unlinked member without Ban Members is refused');
  assert.equal((await go(BOB, PermissionFlagsBits.BanMembers)).ran, true, 'unlinked member with Ban Members can');
  assert.equal((await go(AMY, 0n)).ran, true, 'linked staff with the tick-box can, without the Discord permission');
  assert.equal((await go(JAKE, PermissionFlagsBits.BanMembers)).ran, false, 'linked staff without the tick-box can\'t, even with the Discord permission');
  const AR = require(path.join(SRC, 'features', 'accessRules.js'));
  assert.equal(AR.commandJson(ctx, ban).default_member_permissions, null, 'sent to Discord without the permission, so everyone sees it');
  const info = { access: 'discord', data: new SlashCommandBuilder().setName('userinfo').setDescription('x').setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers), execute: async (i) => { ran.push('userinfo'); await i.reply({ content: 'done' }); } };
  const h3 = createInteractionHandler({ config: ctx.config, commands: new Collection([['userinfo', info]]), ctx });
  ran.length = 0;
  await h3({ commandName: 'userinfo', guildId: MAIN, client: {}, user: { id: BOB, tag: 'x' }, member: { roles: { cache: { hasAny: () => false } } }, memberPermissions: new PermissionsBitField(0n),
    isChatInputCommand: () => true, isAutocomplete: () => false, isButton: () => false, isModalSubmit: () => false, isMessageContextMenuCommand: () => false, inCachedGuild: () => true,
    options: { getSubcommand: () => null, getSubcommandGroup: () => null, data: [] }, reply: async () => {}, deferReply: async () => {}, editReply: async () => {} });
  assert.equal(ran.length, 1, 'commands without a tick-box are left to Discord, as before');
  assert.equal(AR.commandJson(ctx, info).default_member_permissions, String(PermissionFlagsBits.ModerateMembers), 'and Discord still hides them');
  ctx.accessRules.set({ discordFollowsTicks: true, showDiscordCommands: false });
  assert.equal(AR.commandJson(ctx, ban).default_member_permissions, String(PermissionFlagsBits.BanMembers));
  ctx.accessRules.set({ discordFollowsTicks: false, showDiscordCommands: true });
  assert.equal(ctx.accessRules.get().showDiscordCommands, false, 'needs the first switch');
});
