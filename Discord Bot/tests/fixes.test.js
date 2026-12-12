const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const { PushStore } = require(path.join(SRC, 'features', 'push.js'));

test('quiet hours need a different start and end time', () => {
  const p = new PushStore(path.join(tmpDir('push'), 'push.json'));
  assert.throws(() => p.setQuiet('amy', '18:00', '18:00'), /different start and end/);
  assert.deepEqual(p.setQuiet('amy', '22:00', '08:00'), { from: '22:00', to: '08:00' });
  assert.equal(p.setQuiet('amy', '', ''), null);
});
