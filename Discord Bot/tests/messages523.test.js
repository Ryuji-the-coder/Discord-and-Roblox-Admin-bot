// v52.3: messages sent through the bot say who sent them. The owner's have no title.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Collection } = require('discord.js');
const { SRC, tmpDir } = require('./helpers');
const R = (n) => require(path.join(SRC, n));
const { LinkStore } = R('links.js');
const T = R('dmTitle.js');
const dm = R('commands/discord/dm.js');

/** A pretend server where someone uses /dm. Returns what the member got, and what the sender saw. */
async function send({ by = '50', username = 'cool_mod', linked, guildOwner = '1', root = {}, application = { owner: { id: '2' } }, text = 'Hello there', closed = false } = {}) {
  const got = [];
  const seen = [];
  const logs = [];
  const links = new LinkStore(path.join(tmpDir('dm'), 'links.json'));
  if (linked) links.set(by, { robloxId: 77, name: linked });
  const logChannel = { id: '20', send: async (p) => { logs.push(JSON.stringify(p)); return { id: '9' }; } };
  const client = { application, channels: { fetch: async () => logChannel, cache: new Collection([['20', logChannel]]) }, guilds: { cache: new Collection() } };
  const interaction = {
    client, user: { id: by, username, tag: username }, member: { displayName: 'Definitely The Owner' }, guildId: '1000',
    guild: { id: '1000', name: 'My Cafe HR!', ownerId: guildOwner },
    options: { getMember: () => ({ id: '60', user: { id: '60', bot: false }, send: async (p) => { if (closed) throw new Error('Cannot send messages to this user'); got.push(p.embeds[0].toJSON()); } }), getString: () => text },
    reply: async (p) => seen.push(JSON.stringify(p)), deferReply: async () => {}, editReply: async (p) => seen.push(JSON.stringify(p)),
  };
  await dm.execute(interaction, { config: { logChannelId: '20' }, links, ...root });
  return { got, seen: seen.join('\n'), logs: logs.join('\n') };
}

test('/dm says who sent it: their Roblox username once verified, their Discord username until then', async () => {
  const verified = await send({ linked: 'BaristaBen' });
  assert.equal(verified.got[0].title, 'Message from BaristaBen');
  assert.equal(verified.got[0].description, 'Hello there');
  assert.doesNotMatch(verified.seen, /verify/);
  const not = await send();
  assert.equal(not.got[0].title, 'Message from cool\\_mod'); // shown as cool_mod (never their nickname, which anyone can change)
  assert.match(not.seen, /\/verify/);
  for (const r of [verified, not]) assert.doesNotMatch(JSON.stringify(r.got), /staff team|My Cafe HR|Definitely/);
});

test("/dm from the owner is just the message: the server's owner, the bot's owner, or the owner's linked account", async () => {
  let asked = 0;
  const later = { owner: null, fetch: async () => { asked += 1; later.owner = { id: '50' }; } };
  for (const o of [{ guildOwner: '50' }, { application: { owner: { id: '50' } } }, { application: { owner: { id: '900', ownerId: '50' } } }, { application: later }, { application: later }, { root: { rootCtx: { ownerDiscordId: () => '50' } } }, { root: { ownerDiscordId: () => '50' } }]) {
    const r = await send({ linked: 'TheBoss', ...o });
    assert.deepEqual(r.got[0], { color: r.got[0].color, description: 'Hello there' }, JSON.stringify(o));
    assert.match(r.seen, /owner/);
    assert.match(r.logs, /Hello there/); // the staff log still has it
  }
  assert.equal(asked, 1, 'Discord is only asked once');
  // Discord not saying who owns the bot: the sender is named, never hidden by mistake
  const unsure = await send({ linked: 'BaristaBen', application: { owner: null, fetch: async () => { throw new Error('503'); } } });
  assert.equal(unsure.got[0].title, 'Message from BaristaBen');
  assert.equal((await send({ application: null, guildOwner: null })).got[0].title, 'Message from cool\\_mod');
});

test('/dm to someone with closed DMs says so', async () => {
  const r = await send({ closed: true });
  assert.match(r.seen, /could not be delivered/);
  assert.equal(r.logs, '');
});

test('the staff page: the same, and a staff title without a name still says who sent it', () => {
  const ctx = { links: { get: (id) => (id === '5' ? { name: 'LinkedLee' } : null) } };
  const staff = { name: 'ben', roblox: { id: '1', name: 'Barista_Ben' } };
  const owner = { name: 'Admin', owner: true, roblox: { id: '2', name: 'TheBoss' } };
  const t = (account, title) => T.forAccount(ctx, account, title, 'jake', Date.UTC(2026, 11, 28, 12));
  for (const title of ['', '  ', undefined, null, 'Message from the staff team', 'message from {ME}']) assert.deepEqual(t(staff, title), { title: 'Message from Barista\\_Ben', footer: null, plain: 'Message from Barista_Ben' });
  assert.equal(t({ name: 'ben', discordId: '5' }, '').title, 'Message from LinkedLee');
  assert.equal(t({ name: 'ben', discordId: '6' }, '').title, 'Message from ben');
  assert.deepEqual(t(staff, 'Shift on {date}, {player}'), { title: 'Shift on 28 December 2026, jake', footer: 'Sent by Barista_Ben', plain: 'Shift on 28 December 2026, jake' });
  assert.equal(t(staff, 'Hi from {me}').footer, null);
  for (const title of ['', undefined, 'Message from the staff team']) assert.deepEqual(t(owner, title), { title: null, footer: null, plain: '' });
  assert.deepEqual(t(owner, 'Notice'), { title: 'Notice', footer: null, plain: 'Notice' }); // only if the owner types a title
  assert.equal(t(owner, 'Message from {me}').title, 'Message from TheBoss');
  assert.throws(() => t(staff, 'Hi {name}'), /isn't one of/);
  assert.throws(() => t(staff, 'x'.repeat(121)), /120/);
  assert.equal(t({ name: '$&{player}' }, '').plain, 'Message from $&{player}'); // a name is never treated as a code
});
