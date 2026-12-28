'use strict';

/**
 * Small Roblox web-API client that logs in as the bot account using its
 * .ROBLOSECURITY cookie. No third-party Roblox library is used.
 *
 * Endpoints used (all documented in Roblox's Creator Hub reference):
 *   users.roblox.com      /v1/users/authenticated, /v1/usernames/users, /v1/users/{id}, /v1/users
 *   groups.roblox.com     /v1/groups/{g}/roles
 *                         /v1/users/{u}/groups/roles
 *                         /v1/groups/{g}/users/{u}        PATCH = set rank, DELETE = kick
 *                         /v1/groups/{g}/bans[/{u}]       POST = ban, DELETE = unban
 *   thumbnails.roblox.com /v1/users/avatar-headshot
 */

const DEFAULT_HOSTS = {
  users: 'https://users.roblox.com',
  groups: 'https://groups.roblox.com',
  thumbnails: 'https://thumbnails.roblox.com',
  games: 'https://games.roblox.com',
  apis: 'https://apis.roblox.com',
  economy: 'https://economy.roblox.com',
};
const USER_AGENT = 'RobloxGroupDiscordBot/1.0';
const TIMEOUT_MS = 15_000;
const CACHE_MS = 60_000;

class RobloxError extends Error {
  constructor(message, { status = 0, code = null, apiMessage = null } = {}) {
    super(message);
    this.name = 'RobloxError';
    this.status = status;
    this.code = code;
    this.apiMessage = apiMessage;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function explain(status, code, apiMessage, challenged) {
  const detail = apiMessage ? ` (Roblox said: "${apiMessage}")` : '';
  if (status === 401) {
    return 'The Roblox login has expired or is invalid. Copy a fresh .ROBLOSECURITY cookie into settings.txt (START-HERE.md, Step 3) and restart the bot.';
  }
  if (status === 403 && challenged) {
    return 'Roblox asked for an extra security check that a bot cannot complete. Try again later, or do this one on the Roblox website.';
  }
  if (status === 403 && code === 25) {
    return 'Roblox needs 2-Step Verification switched on for the bot account before it can do this (bot account > Settings > Security).';
  }
  if (status === 403 && code === 4) {
    return `Roblox refused: the bot account isn't allowed to manage this member. Their rank must be below the bot's, and the bot's group role needs the matching permission.${detail}`;
  }
  if (status === 403 && code === 19) {
    return `Roblox refused: the bot account's group role doesn't have permission to do this.${detail}`;
  }
  if (status === 403 && code === 0) {
    return `Roblox rejected the request's security token. Run the command again.${detail}`;
  }
  if (status === 429) return 'Roblox is rate-limiting the bot. Wait a minute and try again.';
  if (status >= 500) return `Roblox is having problems right now. Try again in a few minutes.${detail}`;
  if (apiMessage) return `Roblox said: "${apiMessage}"`;
  return `Roblox returned an unexpected error (HTTP ${status}).`;
}

/** The text of Roblox's answer. v52.1: a connection that drops halfway is "couldn't reach Roblox", like any other. */
async function readBody(res) {
  try {
    return await res.text();
  } catch (err) {
    throw new RobloxError(`Couldn't reach Roblox (${err.name === 'TimeoutError' ? 'timed out' : err.message}). Check the internet connection and try again.`);
  }
}

class RobloxClient {
  constructor({ cookie, groupId, apiKey = '', hosts = DEFAULT_HOSTS, fetchImpl = globalThis.fetch }) {
    this.cookie = cookie;
    // v49: rank changes and join requests use the Open Cloud API key when it has group access
    // (it doesn't expire like the cookie). The cookie is used when the key can't do it.
    this.apiKey = String(apiKey || '').trim();
    this.groupKey = { ok: null, checkedAt: 0, error: '' }; // null = not tried yet
    this.lastGroupRoute = { action: '', route: '', at: 0 };
    this.groupId = String(groupId);
    this.hosts = hosts;
    this.fetch = fetchImpl;
    this.csrf = null;
    this._self = null;
    this._roles = null;
    this._standing = null;
  }

  /** Low-level request with cookie login, CSRF token handling and one rate-limit retry. */
  async request(method, url, { body, retryCsrf = true, retryRate = true } = {}) {
    const mutating = method !== 'GET';
    const headers = {
      Cookie: `.ROBLOSECURITY=${this.cookie}`,
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    };
    const init = { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) };
    if (mutating) {
      if (this.csrf) headers['X-CSRF-TOKEN'] = this.csrf;
      if (method !== 'DELETE') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body ?? {});
      }
    }

    let res;
    try {
      res = await this.fetch(url, init);
    } catch (err) {
      throw new RobloxError(`Couldn't reach Roblox (${err.name === 'TimeoutError' ? 'timed out' : err.message}). Check the internet connection and try again.`);
    }

    // Roblox hands out the CSRF token on a 403; store it and retry once.
    const freshToken = res.headers.get('x-csrf-token');
    if (freshToken) this.csrf = freshToken;
    if (freshToken && res.status === 403 && mutating && retryCsrf) {
      return this.request(method, url, { body, retryCsrf: false, retryRate });
    }

    if (res.status === 429 && retryRate) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 2, 5);
      await sleep(wait * 1000);
      return this.request(method, url, { body, retryCsrf, retryRate: false });
    }

    const text = await readBody(res);
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!res.ok) {
      const first = data && Array.isArray(data.errors) ? data.errors[0] : null;
      const code = first && typeof first.code === 'number' ? first.code : null;
      const apiMessage = first && first.message ? String(first.message) : null;
      const challenged = Boolean(res.headers.get('rblx-challenge-id'));
      throw new RobloxError(explain(res.status, code, apiMessage, challenged), { status: res.status, code, apiMessage });
    }
    return data;
  }

  // ---- Accounts ------------------------------------------------------

  /** The account the cookie belongs to: { id, name, displayName }. */
  async getSelf({ fresh = false } = {}) {
    if (!this._self || fresh) {
      this._self = await this.request('GET', `${this.hosts.users}/v1/users/authenticated`);
    }
    return this._self;
  }

  async getUserByName(username) {
    const data = await this.request('POST', `${this.hosts.users}/v1/usernames/users`, {
      body: { usernames: [username], excludeBannedUsers: false },
    });
    const hit = data && Array.isArray(data.data) ? data.data[0] : null;
    return hit ? { id: hit.id, name: hit.name, displayName: hit.displayName || hit.name } : null;
  }

  /** Full profile: { id, name, displayName, created, isBanned, ... } or null. */
  async getUserById(userId) {
    try {
      const u = await this.request('GET', `${this.hosts.users}/v1/users/${userId}`);
      return u ? { ...u, displayName: u.displayName || u.name } : null;
    } catch (err) {
      if (err.status === 404 || err.status === 400) return null;
      throw err;
    }
  }

  /** Accepts a username, @username or numeric user ID. Returns { id, name, displayName } or null. */
  async resolveUser(input) {
    const text = String(input || '').trim().replace(/^@/, '');
    if (!text) return null;
    if (/^[A-Za-z0-9_]{3,20}$/.test(text)) {
      const byName = await this.getUserByName(text);
      if (byName) return byName;
    }
    if (/^\d{1,15}$/.test(text)) {
      const byId = await this.getUserById(text);
      if (byId) return { id: byId.id, name: byId.name, displayName: byId.displayName };
    }
    return null;
  }

  /** Looks up many users at once: { "123": { name, displayName }, ... }. Unknown IDs are left out. */
  async getUsersByIds(userIds) {
    const out = {};
    const ids = [...new Set(userIds.map((id) => Number(id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    for (let i = 0; i < ids.length; i += 100) {
      const data = await this.request('POST', `${this.hosts.users}/v1/users`, {
        body: { userIds: ids.slice(i, i + 100), excludeBannedUsers: false },
      });
      for (const u of (data && data.data) || []) out[String(u.id)] = { name: u.name, displayName: u.displayName || u.name };
    }
    return out;
  }

  async getHeadshot(userId) {
    const data = await this.request(
      'GET',
      `${this.hosts.thumbnails}/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`,
    );
    const hit = data && Array.isArray(data.data) ? data.data[0] : null;
    return hit && hit.imageUrl ? hit.imageUrl : null;
  }

  /** Full-body avatar picture, or null. */
  async getAvatar(userId) {
    const data = await this.request('GET', `${this.hosts.thumbnails}/v1/users/avatar?userIds=${userId}&size=420x420&format=Png&isCircular=false`);
    const hit = data && Array.isArray(data.data) ? data.data[0] : null;
    return hit && hit.imageUrl ? hit.imageUrl : null;
  }

  /** Earlier usernames, newest first: ['OldName', ...]. */
  async getUsernameHistory(userId) {
    const data = await this.request('GET', `${this.hosts.users}/v1/users/${userId}/username-history?limit=10&sortOrder=Desc`);
    return data && Array.isArray(data.data) ? data.data.map((x) => x.name).filter(Boolean) : [];
  }

  /** Likes and dislikes for games: { "<universeId>": { up, down } }. */
  async getGameVotes(universeIds) {
    const ids = universeIds.map(String).filter((x) => /^\d+$/.test(x));
    if (!ids.length) return {};
    const data = await this.request('GET', `${this.hosts.games}/v1/games/votes?universeIds=${ids.join(',')}`);
    const out = {};
    for (const v of (data && data.data) || []) out[String(v.id)] = { up: v.upVotes || 0, down: v.downVotes || 0 };
    return out;
  }

  /** The group's icon picture, or null. */
  async getGroupIcon() {
    const data = await this.request('GET', `${this.hosts.thumbnails}/v1/groups/icons?groupIds=${this.groupId}&size=420x420&format=Png&isCircular=false`);
    const hit = data && Array.isArray(data.data) ? data.data[0] : null;
    return hit && hit.imageUrl ? hit.imageUrl : null;
  }

  /** The first screenshot/thumbnail of a game, or null. */
  async getGameThumbnail(universeId) {
    const data = await this.request('GET', `${this.hosts.thumbnails}/v1/games/multiget/thumbnails?universeIds=${universeId}&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false`);
    const game = data && Array.isArray(data.data) ? data.data[0] : null;
    const hit = game && Array.isArray(game.thumbnails) ? game.thumbnails[0] : null;
    return hit && hit.imageUrl ? hit.imageUrl : null;
  }

  // ---- Group: reading ------------------------------------------------

  /** All roles in the group: [{ id, name, rank, memberCount }], cached for a minute. */
  async getRoles({ fresh = false } = {}) {
    if (!fresh && this._roles && Date.now() - this._roles.at < CACHE_MS) return this._roles.value;
    const data = await this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}/roles?includePrivate=false`);
    const roles = data && Array.isArray(data.roles) ? data.roles : [];
    this._roles = { at: Date.now(), value: roles };
    return roles;
  }

  /** The user's role in the group ({ id, name, rank }) or null if they are not a member. */
  async getMembership(userId) {
    const data = await this.request('GET', `${this.hosts.groups}/v1/users/${userId}/groups/roles?includeLocked=true`);
    const list = data && Array.isArray(data.data) ? data.data : [];
    const hit = list.find((entry) => entry.group && String(entry.group.id) === this.groupId);
    return hit && hit.role ? { id: hit.role.id, name: hit.role.name, rank: hit.role.rank } : null;
  }

  /** The bot account and its rank: { id, name, rank, roleName }. Cached for a minute. */
  async getBotStanding({ fresh = false } = {}) {
    if (!fresh && this._standing && Date.now() - this._standing.at < CACHE_MS) return this._standing.value;
    const self = await this.getSelf();
    if (!self || !self.id) throw new RobloxError("Roblox didn't say which account the bot is logged in as. Try again in a minute.");
    const role = await this.getMembership(self.id);
    const value = {
      id: self.id,
      name: self.name,
      rank: role ? role.rank : 0,
      roleName: role ? role.name : 'Not in the group',
    };
    this._standing = { at: Date.now(), value };
    return value;
  }

  // ---- Group: actions ------------------------------------------------

  /** Open Cloud request with the API key (throws RobloxError with .status on failure). */
  async cloudRequest(method, path, body) {
    const headers = { 'x-api-key': this.apiKey, Accept: 'application/json', 'User-Agent': USER_AGENT };
    const init = { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await this.fetch(`${this.hosts.apis}${path}`, init);
    } catch (err) {
      throw new RobloxError(`Couldn't reach Roblox (${err.name === 'TimeoutError' ? 'timed out' : err.message}).`);
    }
    const text = await readBody(res);
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      const apiMessage = data && (data.message || (data.errors && data.errors[0] && data.errors[0].message)) ? String(data.message || data.errors[0].message) : null;
      throw new RobloxError(explain(res.status, null, apiMessage, false), { status: res.status, apiMessage });
    }
    return data;
  }

  /** Should group actions try the API key first? (Skips it for an hour after it was refused.) */
  useGroupKey() {
    if (!this.apiKey) return false;
    if (this.groupKey.ok === false && Date.now() - this.groupKey.checkedAt < 60 * 60_000) return false;
    return true;
  }

  /** Runs a group action with the API key first, then the cookie if the key can't do it. */
  async groupAction(action, viaKey, viaCookie) {
    if (this.useGroupKey()) {
      try {
        const out = await viaKey();
        this.groupKey = { ok: true, checkedAt: Date.now(), error: '' };
        this.lastGroupRoute = { action, route: 'API key', at: Date.now() };
        return out;
      } catch (err) {
        const status = Number(err && err.status) || 0;
        // 400/401/403/404: the key isn't allowed to do this (or Roblox doesn't support it): use the cookie
        // v52.1: Roblox being down or busy, or this person not having asked to join, says nothing about the key
        if ([400, 401, 403, 404].includes(status) && !err.notTheKey) this.groupKey = { ok: false, checkedAt: Date.now(), error: String(err.message || err) };
      }
    }
    const out = await viaCookie();
    this.lastGroupRoute = { action, route: 'cookie', at: Date.now() };
    return out;
  }

  setRole(userId, roleId) {
    const viaCookie = () => this.request('PATCH', `${this.hosts.groups}/v1/groups/${this.groupId}/users/${userId}`, {
      body: { roleId: Number(roleId) },
    });
    const viaKey = async () => {
      const g = this.groupId;
      const want = `groups/${g}/roles/${Number(roleId)}`;
      await this.cloudRequest('POST', `/cloud/v2/groups/${g}/memberships/${userId}:assignRole`, { role: want });
      // Groups can now give someone several roles: take away their other ones so it's a rank change
      const list = await this.cloudRequest('GET', `/cloud/v2/groups/${g}/memberships?maxPageSize=10&filter=${encodeURIComponent(`user == 'users/${userId}'`)}`).catch(() => null);
      const m = list && Array.isArray(list.groupMemberships) ? list.groupMemberships[0] : null;
      const roles = m ? (Array.isArray(m.roles) && m.roles.length ? m.roles : [m.role].filter(Boolean)) : [];
      for (const r of roles) {
        if (String(r) !== want) await this.cloudRequest('POST', `/cloud/v2/groups/${g}/memberships/${userId}:unassignRole`, { role: String(r) });
      }
      return {};
    };
    return this.groupAction('rank change', viaKey, viaCookie);
  }

  /** Kick ("exile") a member from the group. */
  exile(userId) {
    return this.request('DELETE', `${this.hosts.groups}/v1/groups/${this.groupId}/users/${userId}`);
  }

  ban(userId) {
    return this.request('POST', `${this.hosts.groups}/v1/groups/${this.groupId}/bans/${userId}`);
  }

  unban(userId) {
    return this.request('DELETE', `${this.hosts.groups}/v1/groups/${this.groupId}/bans/${userId}`);
  }

  /** The ban record if the user is banned from the group, otherwise null. */
  async getBan(userId) {
    try {
      const data = await this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}/bans/${userId}`);
      return data && data.user ? data : null;
    } catch (err) {
      if (err.status === 404 || err.status === 400) return null;
      throw err;
    }
  }

  // ---- Group: info, shout, members of a rank ----------------------------

  /** { name, description, memberCount, owner: { userId, username }, shout: { body, poster, updated } } */
  async getGroupInfo() {
    return this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}`);
  }

  /** Posts the group shout (the message at the top of the group page). */
  async setShout(message) {
    // Roblox moved this from groups.roblox.com to apis.roblox.com/legacy-groups (the old address now gives 404).
    const body = { message: String(message) };
    const urls = [];
    if (this.hosts.apis) urls.push(`${this.hosts.apis}/legacy-groups/v1/groups/${this.groupId}/status`);
    urls.push(`${this.hosts.groups}/v1/groups/${this.groupId}/status`);
    let best = null;
    for (const url of urls) {
      try {
        return await this.request('PATCH', url, { body });
      } catch (err) {
        if (![401, 404, 405].includes(err.status)) throw err; // a real answer, e.g. no permission to post shouts
        if (!best || best.status === 404) best = err;
      }
    }
    throw best;
  }

  /** Up to 100 members holding one role: { members: [{ userId, username, displayName }], more }. */
  async listRoleMembers(roleId) {
    const data = await this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}/roles/${roleId}/users?limit=100&sortOrder=Desc`);
    return { members: (data && Array.isArray(data.data) ? data.data : []), more: Boolean(data && data.nextPageCursor) };
  }

  // ---- Games ------------------------------------------------------------

  /** Public info about an experience: { name, playing, visits, maxPlayers, favoritedCount, rootPlaceId, updated } or null. */
  async getGame(universeId) {
    const data = await this.request('GET', `${this.hosts.games}/v1/games?universeIds=${universeId}`);
    return data && Array.isArray(data.data) && data.data[0] ? data.data[0] : null;
  }

  // ---- Group: join requests -------------------------------------------

  /** Pending join requests, newest first: { requests: [{ id, name, displayName, created }], more }. */
  async listJoinRequests(limit = 25) {
    const data = await this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}/join-requests?limit=${limit}&sortOrder=Desc`);
    const rows = data && Array.isArray(data.data) ? data.data : [];
    return {
      requests: rows.map((row) => {
        const u = row.requester || {};
        const name = u.username || u.name || 'Unknown';
        return { id: u.userId ?? u.id ?? null, name, displayName: u.displayName || name, created: row.created || null };
      }),
      more: Boolean(data && data.nextPageCursor),
    };
  }

  /** The Open Cloud id of someone's join request (throws 404 if they haven't asked to join). */
  async joinRequestId(userId) {
    const g = this.groupId;
    const data = await this.cloudRequest('GET', `/cloud/v2/groups/${g}/join-requests?maxPageSize=10&filter=${encodeURIComponent(`user == 'users/${userId}'`)}`);
    const row = data && Array.isArray(data.groupJoinRequests) ? data.groupJoinRequests[0] : null;
    if (!row || !row.path) throw Object.assign(new RobloxError("That person hasn't asked to join the group.", { status: 404 }), { notTheKey: true });
    return String(row.path).split('/').pop();
  }

  acceptJoinRequest(userId) {
    return this.groupAction('join request accepted',
      async () => { const id = await this.joinRequestId(userId); return this.cloudRequest('POST', `/cloud/v2/groups/${this.groupId}/join-requests/${id}:accept`, {}); },
      () => this.request('POST', `${this.hosts.groups}/v1/groups/${this.groupId}/join-requests/users/${userId}`));
  }

  declineJoinRequest(userId) {
    return this.groupAction('join request declined',
      async () => { const id = await this.joinRequestId(userId); return this.cloudRequest('POST', `/cloud/v2/groups/${this.groupId}/join-requests/${id}:decline`, {}); },
      () => this.request('DELETE', `${this.hosts.groups}/v1/groups/${this.groupId}/join-requests/users/${userId}`));
  }

  /** Can the API key read this group's join requests? true / false / null (no key). Used by Health alerts. */
  async checkGroupKey() {
    if (!this.apiKey) return null;
    try {
      await this.cloudRequest('GET', `/cloud/v2/groups/${this.groupId}/join-requests?maxPageSize=1`);
      this.groupKey = { ok: true, checkedAt: Date.now(), error: '' };
      return true;
    } catch (err) {
      this.groupKey = { ok: false, checkedAt: Date.now(), error: String(err.message || err), status: Number(err.status) || 0 };
      return false;
    }
  }

  // ---- Group: audit log -----------------------------------------------

  /**
   * Roblox's own record of group actions, newest first.
   * actionType: e.g. "ChangeRank". actorId: only actions done BY this user.
   */
  async getAuditLog({ actionType, actorId, limit = 25 } = {}) {
    const params = new URLSearchParams({ limit: String(limit), sortOrder: 'Desc' });
    if (actionType) params.set('actionType', actionType);
    if (actorId) params.set('userId', String(actorId));
    const data = await this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}/audit-log?${params}`);
    return {
      entries: data && Array.isArray(data.data) ? data.data : [],
      more: Boolean(data && data.nextPageCursor),
    };
  }

  /** Newest group wall posts: [{ id, body, poster: { user: { userId, username } }, created }]. */
  async getWallPosts() {
    const data = await this.request('GET', `${this.hosts.groups}/v2/groups/${this.groupId}/wall/posts?limit=50&sortOrder=Desc`);
    return data && Array.isArray(data.data) ? data.data : [];
  }

  /** Deletes a group wall post (needs "Delete group wall posts"). */
  deleteWallPost(postId) {
    return this.request('DELETE', `${this.hosts.groups}/v1/groups/${this.groupId}/wall/posts/${Number(postId)}`);
  }

  /** Group sales (game passes, developer products, items), newest first: { sales: [...], cursor }. Needs "View group funds". */
  async getGroupSales(cursor = '') {
    const params = new URLSearchParams({ limit: '100', transactionType: 'Sale', sortOrder: 'Desc' });
    if (cursor) params.set('cursor', cursor);
    const data = await this.request('GET', `${this.hosts.economy || DEFAULT_HOSTS.economy}/v2/groups/${this.groupId}/transactions?${params}`);
    return { sales: data && Array.isArray(data.data) ? data.data : [], cursor: data && data.nextPageCursor ? data.nextPageCursor : '' };
  }

  /** Most recent bans: { bans: [...], more: boolean }. */
  async listBans(limit = 25) {
    const data = await this.request('GET', `${this.hosts.groups}/v1/groups/${this.groupId}/bans?limit=${limit}&sortOrder=Desc`);
    return {
      bans: data && Array.isArray(data.data) ? data.data : [],
      more: Boolean(data && data.nextPageCursor),
    };
  }
}

module.exports = { RobloxClient, RobloxError, DEFAULT_HOSTS };
