const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC } = require('./helpers');
const { RobloxClient } = require(path.join(SRC, 'roblox.js'));

function fakeFetch(rules) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push(`${method} ${url.replace(/^https:\/\/[a-z.]+/, '')}${init.headers && init.headers['x-api-key'] ? ' [key]' : ''}`);
    for (const [re, reply] of rules) {
      if (re.test(`${method} ${url}`)) {
        const { status = 200, body = {} } = typeof reply === 'function' ? reply(url, init) : reply;
        return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      }
    }
    return new Response('{}', { status: 200 });
  };
  fn.calls = calls;
  return fn;
}

test('rank change uses the API key, and takes away the old role', async () => {
  const f = fakeFetch([
    [/GET .*cloud\/v2\/groups\/10\/memberships\?/, { body: { groupMemberships: [{ roles: ['groups/10/roles/7', 'groups/10/roles/3'] }] } }],
  ]);
  const r = new RobloxClient({ cookie: 'c', groupId: 10, apiKey: 'k', fetchImpl: f });
  await r.setRole(55, 7);
  assert.deepEqual(f.calls, [
    'POST /cloud/v2/groups/10/memberships/55:assignRole [key]',
    `GET /cloud/v2/groups/10/memberships?maxPageSize=10&filter=${encodeURIComponent("user == 'users/55'")} [key]`,
    'POST /cloud/v2/groups/10/memberships/55:unassignRole [key]',
  ]);
  assert.equal(r.lastGroupRoute.route, 'API key');
});

test('if the key has no group access, the cookie is used (and the key is skipped for a while)', async () => {
  const f = fakeFetch([[/assignRole/, { status: 403, body: { message: 'Insufficient scope' } }]]);
  const r = new RobloxClient({ cookie: 'c', groupId: 10, apiKey: 'k', fetchImpl: f });
  await r.setRole(55, 7);
  assert.equal(f.calls.at(-1), 'PATCH /v1/groups/10/users/55');
  assert.equal(r.lastGroupRoute.route, 'cookie');
  f.calls.length = 0;
  await r.setRole(56, 7);
  assert.deepEqual(f.calls, ['PATCH /v1/groups/10/users/56'], 'goes straight to the cookie next time');
});

test('no API key: the cookie is used as before', async () => {
  const f = fakeFetch([]);
  const r = new RobloxClient({ cookie: 'c', groupId: 10, fetchImpl: f });
  await r.acceptJoinRequest(9);
  assert.deepEqual(f.calls, ['POST /v1/groups/10/join-requests/users/9']);
});

test('join requests are accepted and declined with the key', async () => {
  const f = fakeFetch([[/GET .*join-requests\?/, { body: { groupJoinRequests: [{ path: 'groups/10/join-requests/999', user: 'users/9' }] } }]]);
  const r = new RobloxClient({ cookie: 'c', groupId: 10, apiKey: 'k', fetchImpl: f });
  await r.acceptJoinRequest(9);
  assert.equal(f.calls.at(-1), 'POST /cloud/v2/groups/10/join-requests/999:accept [key]');
  await r.declineJoinRequest(9);
  assert.equal(f.calls.at(-1), 'POST /cloud/v2/groups/10/join-requests/999:decline [key]');
});

test('a Roblox outage with the key falls back to the cookie but tries the key again next time', async () => {
  let down = true;
  const f = fakeFetch([[/assignRole/, () => (down ? { status: 503 } : { status: 200 })]]);
  const r = new RobloxClient({ cookie: 'c', groupId: 10, apiKey: 'k', fetchImpl: f });
  await r.setRole(55, 7);
  assert.equal(r.lastGroupRoute.route, 'cookie');
  down = false;
  await r.setRole(55, 7);
  assert.equal(r.lastGroupRoute.route, 'API key');
});
