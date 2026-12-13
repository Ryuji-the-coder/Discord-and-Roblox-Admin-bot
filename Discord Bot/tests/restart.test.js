const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');

process.env.BOT_DATA_DIR = tmpDir('restart');
const R = require(path.join(SRC, 'big', 'restart.js'));

test('how the bot is kept running is recognised', () => {
  assert.equal(R.supervisor({ XPC_SERVICE_NAME: 'com.robloxadminbot.bot' }), 'launchd');
  assert.equal(R.supervisor({ BOT_IN_DOCKER: '1' }), 'docker');
  assert.equal(R.supervisor({ XPC_SERVICE_NAME: '0' }), 'none');
  assert.equal(R.supervisor({}), 'none');
});

test('an update that keeps failing to start is undone after 3 tries', () => {
  R.writeStatus({ state: 'starting', from: '49.1.0', to: '50.0.0', copy: 'code-x', tries: 0, at: Date.now(), error: '' });
  const rolled = [];
  const exits = [];
  for (let i = 0; i < 3; i++) R.onStart({ rollback: (n) => rolled.push(n), exit: (c) => exits.push(c), log: () => {} });
  assert.equal(rolled.length, 0, 'not after 3 tries');
  R.onStart({ rollback: (n) => rolled.push(n), exit: (c) => exits.push(c), log: () => {} });
  assert.deepEqual(rolled, ['code-x']);
  assert.deepEqual(exits, [75]);
  assert.equal(R.lastUpdate().state, 'rolledback');
});

test('an update that starts is marked as worked', () => {
  R.writeStatus({ state: 'starting', from: '49.1.0', to: '50.0.0', copy: 'code-x', tries: 0, at: Date.now(), error: '' });
  R.onStart({ rollback: () => { throw new Error('should not roll back'); }, exit: () => {}, log: () => {} });
  R.onReady();
  assert.equal(R.lastUpdate().state, 'done');
  assert.equal(R.lastUpdate().tries, 1);
});

test('a start-up problem is remembered (first line only) for the dashboard', () => {
  R.writeStatus({ state: 'starting', from: '1', to: '2', copy: '', tries: 1, at: Date.now(), error: '' });
  R.onFail('settings.txt needs fixing: X\n    at somewhere');
  assert.equal(R.lastUpdate().error, 'settings.txt needs fixing: X');
});
