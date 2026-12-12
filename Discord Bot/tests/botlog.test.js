const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { SRC, tmpDir } = require('./helpers');
const B = require(path.join(SRC, 'features', 'botLog.js'));

test('log entries are saved and can be searched', () => {
  const store = new B.BotLogStore(path.join(tmpDir('botlog'), 'bot-log.json'));
  store.add({ action: 'Game ban', target: 'Player1', by: 'mod', reason: 'exploiting', details: '', kind: B.kindOf('Game ban'), server: '1', serverName: 'Main' });
  store.add({ action: 'Shift claimed', target: '', by: 'host', reason: '', details: '', kind: B.kindOf('Shift claimed'), server: '1', serverName: 'Main' });
  assert.equal(store.items.length, 2);
  const e = B.fromEmbed({ title: 'Kick', fields: [{ name: 'Target', value: 'Bob' }, { name: 'By', value: 'Amy' }, { name: 'Reason', value: 'spam' }], footer: { text: 'Case #12' } });
  assert.equal(e.action, 'Kick');
  assert.equal(e.target, 'Bob');
  assert.equal(e.case, 12);
});

test('in-game admin panel posts in a log channel are picked up when the add-on is on', async () => {
  const client = new EventEmitter();
  client.guilds = { cache: new Map() };
  let on = false;
  const root = { config: { serverId: '1', logChannelId: '55' }, addons: { enabled: (k) => on && k === 'gamepanellog' }, botLog: new B.BotLogStore(path.join(tmpDir('botlog2'), 'bot-log.json')) };
  B.install(root, client);
  client.emit('messageCreate', { webhookId: '9', channelId: '55', embeds: [{ title: 'In-game panel: Unban' }] });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(root.botLog.items.length, 0, 'add-on off: nothing is picked up');
  on = true;
  client.emit('messageCreate', { webhookId: '9', channelId: '55', embeds: [{ title: 'In-game panel: Ban', fields: [{ name: 'Target', value: 'x' }] }] });
  client.emit('messageCreate', { webhookId: '9', channelId: '56', embeds: [{ title: 'In-game panel: Kick' }] });
  client.emit('messageCreate', { webhookId: null, channelId: '55', embeds: [{ title: 'In-game panel: Warn' }] });
  await new Promise((r) => setTimeout(r, 50));
  const actions = root.botLog.items.map((x) => x.action);
  assert.deepEqual(actions, ['In-game panel: Ban']);
});
