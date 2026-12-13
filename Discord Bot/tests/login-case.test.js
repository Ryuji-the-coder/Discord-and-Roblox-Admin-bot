const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC, tmpDir } = require('./helpers');
const { DashboardUsers } = require(path.join(SRC, 'dashboardUsers.js'));

test('usernames ignore capitals and spaces; passwords must match exactly', () => {
  const users = new DashboardUsers(path.join(tmpDir('case'), 'u.json'), { ownerName: 'Owner', ownerPassword: 'Owner-Password-1' });
  users.add('Jake', 'Jake-Password-1', [], 'Owner');
  for (const name of ['jake', 'JAKE', 'Jake', ' jAkE ']) assert.ok(users.check(name, 'Jake-Password-1'), `${name} should log in`);
  for (const pw of ['jake-password-1', 'JAKE-PASSWORD-1', 'Jake-Password-1 ']) assert.ok(!users.check('jake', pw), `${pw} should not work`);
  for (const name of ['owner', 'OWNER']) assert.ok(users.check(name, 'Owner-Password-1'));
  assert.ok(!users.check('owner', 'owner-password-1'));
  assert.throws(() => users.add('JAKE', 'Other-Password-1', [], 'Owner'), /already an account/);
});
