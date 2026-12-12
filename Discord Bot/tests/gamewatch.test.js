const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC } = require('./helpers');
const live = require(path.join(SRC, 'liveServers.js'));
const G = require(path.join(SRC, 'addons', 'gamewatch.js'));

function setup() {
  const state = new Map();
  const sent = [];
  let servers = 0;
  let bansOk = true;
  const ctx = {
    config: { universeId: '5550001', gameUniverseIds: [], logChannelId: '55' },
    addons: { enabled: (k) => k === 'gamewatch' },
    addonState: { get: (k, d) => (state.has(k) ? state.get(k) : d), set: (k, v) => state.set(k, v) },
    roblox: { getGame: async () => ({ name: 'Cafe', playing: 5 }) },
    cloud: {
      configured: true,
      listDataStoreEntryIds: async () => Array.from({ length: servers }, (_, i) => `job${i}`),
      getDataStoreText: async (u, s, id) => JSON.stringify({ jobId: id, updated: Date.now() / 1000, players: [] }),
      request: async () => { if (!bansOk) throw Object.assign(new Error('Forbidden'), { status: 403 }); return {}; },
    },
    ownerDiscordId: () => null,
  };
  const client = { channels: { fetch: async () => ({ send: async (p) => { sent.push(p.embeds[0].data.title); return {}; } }) } };
  return { ctx, client, sent, set: (n, b) => { servers = n; bansOk = b; live.resetLiveCache && live.resetLiveCache(); } };
}

test('game check posts new problems once, and again when fixed', async () => {
  const t = setup();
  t.set(0, true);
  await G.checkGames(t.ctx, t.client);
  assert.deepEqual(t.sent, ['⚠️ Game check: a problem']);
  await G.checkGames(t.ctx, t.client);
  assert.equal(t.sent.length, 1, 'not posted again while still broken');
  t.set(2, false);
  await G.checkGames(t.ctx, t.client);
  assert.deepEqual(t.sent.slice(1), ['⚠️ Game check: a problem', '✅ Game check: working again']);
  const r = await G.runGameChecks(t.ctx);
  assert.match(G.summary(r), /can't read this game's bans/);
  t.set(2, true);
  assert.match(G.summary(await G.runGameChecks(t.ctx)), /Everything looks fine. Cafe: 5 playing, 2 servers reporting/);
});
