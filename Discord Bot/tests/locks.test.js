const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const { PlusStore } = require(path.join(SRC, 'plus', 'store.js'));
const G = require(path.join(SRC, 'plus', 'game.js'));

test('staff-only mode can be booked, runs once when due, and repeats', async () => {
  const store = new PlusStore(path.join(tmpDir('locks'), 'plus.json'));
  const calls = [];
  const root = {
    plusStore: store, plus: store,
    addons: { enabled: (k) => k === 'stafflock', settings: () => ({ minRank: 5, message: '', kickNow: false }) },
    config: { groupId: 1, universeId: '5550001', gameUniverseIds: [], logChannelId: '' },
    cloud: { configured: true, setDataStoreValue: async (u, s, k, v) => calls.push(['store', v.on]), publish: async (v) => calls.push(['publish', v.on]) },
  };
  root.rootCtx = root;
  const ps = require(path.join(SRC, 'plus', 'store.js')).ps;
  // make ps(root) return our store
  const real = ps(root);
  const t = Date.now();
  const item = G.scheduleLock(root, { at: t + 120_000, on: true, repeat: 'daily', by: 'amy' }, t);
  assert.equal(real.locks.length, 1);
  assert.deepEqual(await G.runLocks(root, null, t + 60_000), [], 'not due yet');
  const did = await G.runLocks(root, null, t + 125_000);
  assert.deepEqual(did, [`lock:${item.id}`]);
  assert.ok(calls.some((c) => c[0] === 'publish' && c[1] === true), 'the game was told');
  const next = real.locks.filter((x) => !x.done);
  assert.equal(next.length, 1, 'booked again for tomorrow');
  assert.ok(next[0].at > t + 86_000_000);
  assert.throws(() => G.scheduleLock(root, { at: t + 10_000, on: false, by: 'amy' }, t), /at least a minute/);
});
