'use strict';

/**
 * Roblox Open Cloud client for GAME moderation. Uses an API key (not the cookie).
 *
 *   Ban API:    GET/PATCH /cloud/v2/universes/{universe}/user-restrictions/{user}
 *               GET       /cloud/v2/universes/{universe}/user-restrictions
 *   Messaging:  POST      /cloud/v2/universes/{universe}:publishMessage
 *               (the GameModeration script inside the game listens for these)
 */

const { RobloxError } = require('./roblox');

const DEFAULT_BASE = 'https://apis.roblox.com';
const TIMEOUT_MS = 15_000;

/** The topic name the in-game GameModeration script listens on. Must match that script. */
const TOPIC = 'DiscordModeration';

class OpenCloudError extends RobloxError {
  constructor(message, details) {
    super(message, details);
    this.name = 'OpenCloudError';
  }
}

function explain(status, apiMessage) {
  const detail = apiMessage ? ` (Roblox said: "${apiMessage}")` : '';
  if (status === 401) {
    return `Roblox rejected the API key. Check ROBLOX_API_KEY in settings.txt. It may have expired or been regenerated.${detail}`;
  }
  if (status === 403) {
    return `The API key isn't allowed to do this. Check the key has the Ban and Messaging permissions for this experience (START-HERE.md, Step 6) and that ROBLOX_UNIVERSE_ID is the right experience.${detail}`;
  }
  if (status === 404) return `Roblox couldn't find that experience or user. Check ROBLOX_UNIVERSE_ID in settings.txt.${detail}`;
  if (status === 429) return "Roblox is rate-limiting this. A player's game ban can only be changed twice a minute. Wait a minute and try again.";
  if (status >= 500) return `Roblox is having problems right now. Try again in a few minutes.${detail}`;
  if (apiMessage) return `Roblox said: "${apiMessage}"`;
  return `Roblox returned an unexpected error (HTTP ${status}).`;
}

/** Turns Roblox's restriction object into something simple to use. */
function normalise(restriction) {
  const r = restriction || {};
  const g = r.gameJoinRestriction || {};
  const fromUser = /^users\/(\d+)$/.exec(String(r.user || ''));
  const fromPath = /user-restrictions\/(\d+)$/.exec(String(r.path || ''));
  const startMs = g.startTime ? Date.parse(g.startTime) : NaN;
  const seconds = g.duration ? parseInt(String(g.duration), 10) : NaN;
  const expiresAt = Number.isFinite(startMs) && Number.isFinite(seconds) ? startMs + seconds * 1000 : null;
  return {
    userId: fromUser ? fromUser[1] : fromPath ? fromPath[1] : null,
    active: g.active === true,
    /** True only if the ban is switched on AND has not run out. */
    banned: g.active === true && (expiresAt === null || expiresAt > Date.now()),
    permanent: g.active === true && expiresAt === null,
    expiresAt,
    startedAt: Number.isFinite(startMs) ? startMs : null,
    privateReason: g.privateReason || '',
    displayReason: g.displayReason || '',
    excludeAltAccounts: g.excludeAltAccounts === true,
  };
}

/** The text of Roblox's answer. v52.1: a connection that drops halfway is "couldn't reach Roblox", like any other. */
async function readBody(res) {
  try {
    return await res.text();
  } catch (err) {
    throw new OpenCloudError(`Couldn't reach Roblox (${err.name === 'TimeoutError' ? 'timed out' : err.message}). Check the internet connection and try again.`);
  }
}

class OpenCloudClient {
  constructor({ apiKey, universeId, base = DEFAULT_BASE, fetchImpl = globalThis.fetch }) {
    this.apiKey = apiKey || '';
    this.universeId = universeId || '';
    this.base = base;
    this.fetch = fetchImpl;
  }

  /** False until both ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID are filled in. */
  get configured() {
    return Boolean(this.apiKey && this.universeId);
  }

  async request(method, path, body) {
    const headers = { 'x-api-key': this.apiKey, Accept: 'application/json' };
    const init = { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let res;
    try {
      res = await this.fetch(`${this.base}${path}`, init);
    } catch (err) {
      throw new OpenCloudError(`Couldn't reach Roblox (${err.name === 'TimeoutError' ? 'timed out' : err.message}). Check the internet connection and try again.`);
    }

    const text = await readBody(res);
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const apiMessage = data && (data.message || (Array.isArray(data.errors) && data.errors[0] && data.errors[0].message)) || null;
      throw new OpenCloudError(explain(res.status, apiMessage ? String(apiMessage) : null), {
        status: res.status,
        apiMessage: apiMessage ? String(apiMessage) : null,
      });
    }
    return data;
  }

  /**
   * v47: publishes (or only saves) a whole place file (.rbxl or .rbxlx) as a new version of a place.
   * Needs an API key with the "universe" publish permission (and "universe-places" write to only save).
   * Returns the new version number.
   */
  async publishPlace(universeId, placeId, file, { publish = true } = {}) {
    if (!/^\d+$/.test(String(universeId)) || !/^\d+$/.test(String(placeId))) throw new OpenCloudError('Pick a game and a place.');
    const head = Buffer.from(file).subarray(0, 64).toString('latin1');
    const binary = head.startsWith('<roblox!');
    const xml = !binary && /^\s*(<\?xml[^>]*>\s*)?<roblox[\s>]/i.test(head);
    if (!binary && !xml) throw new OpenCloudError("That isn't a Roblox place file. In Studio, use File > Save to File, then upload the .rbxl file.");
    if (file.length > 100 * 1024 * 1024) throw new OpenCloudError('That place file is over 100 MB, which is the most Roblox accepts this way. Publish it from Studio instead.');
    let res;
    try {
      res = await this.fetch(`${this.base}/universes/v1/${universeId}/places/${placeId}/versions?versionType=${publish ? 'Published' : 'Saved'}`, {
        method: 'POST',
        headers: { 'x-api-key': this.apiKey, 'Content-Type': xml ? 'application/xml' : 'application/octet-stream', Accept: 'application/json' },
        body: file,
        signal: AbortSignal.timeout(5 * 60_000),
      });
    } catch (err) {
      throw new OpenCloudError(`Couldn't reach Roblox (${err.name === 'TimeoutError' ? 'timed out' : err.message}). Check the internet connection and try again.`);
    }
    const text = await readBody(res);
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const apiMessage = data && (data.message || (Array.isArray(data.errors) && data.errors[0] && data.errors[0].message)) || '';
      let msg;
      if (res.status === 401 || res.status === 403) {
        msg = `Roblox said the API key isn't allowed to ${publish ? 'publish' : 'save'} this game. On the Creator Dashboard: Open Cloud > API Keys > your key > Edit > Access Permissions > add "universe" with the "publish" operation (and "universe-places" with "write") for this game, then Save. The key in settings.txt stays the same.`;
      } else if (res.status === 404) {
        msg = "Roblox couldn't find that place in that game. Check the Place ID (it must belong to the game you picked).";
      } else if (res.status === 409) {
        msg = 'Roblox is still busy with another upload of this place. Wait a minute and try again.';
      } else if (res.status === 413) {
        msg = 'That place file is too big for Roblox to take this way. Publish it from Studio instead.';
      } else {
        msg = `Roblox couldn't take the place file (error ${res.status}).`;
      }
      throw new OpenCloudError(`${msg}${apiMessage ? ` (Roblox said: ${String(apiMessage).slice(0, 200)})` : ''}`, { status: res.status, apiMessage: apiMessage || null });
    }
    return data && data.versionNumber != null ? Number(data.versionNumber) : null;
  }

  restrictionPath(userId) {
    return `/cloud/v2/universes/${this.universeId}/user-restrictions/${userId}`;
  }

  /** The player's game-ban state (see normalise above). */
  async getRestriction(userId) {
    return normalise(await this.request('GET', this.restrictionPath(userId)));
  }

  /**
   * Switches a game ban on or off, then reads it back to make sure it really changed
   * (Roblox can answer "OK" without changing anything when the key lacks permission).
   * durationSeconds: leave empty for a permanent ban.
   */
  async setRestriction(userId, { active, durationSeconds, privateReason, displayReason, excludeAltAccounts }) {
    const gameJoinRestriction = { active: Boolean(active) };
    if (active) {
      if (durationSeconds) gameJoinRestriction.duration = `${Math.floor(durationSeconds)}s`;
      if (privateReason) gameJoinRestriction.privateReason = String(privateReason).slice(0, 1000);
      if (displayReason) gameJoinRestriction.displayReason = String(displayReason).slice(0, 400);
      gameJoinRestriction.excludeAltAccounts = Boolean(excludeAltAccounts);
    }
    await this.request('PATCH', this.restrictionPath(userId), { gameJoinRestriction });

    const after = await this.getRestriction(userId);
    if (after.active !== Boolean(active)) {
      throw new OpenCloudError(
        "Roblox accepted the request but the ban did not change. The API key is probably missing the Write permission for user restrictions (START-HERE.md, Step 6).",
        { status: 200 },
      );
    }
    return after;
  }

  /**
   * Players with a game ban in force right now. Roblox's list includes old,
   * lifted bans too, so this reads up to maxPages pages and keeps the live ones.
   */
  async listActiveBans({ maxPages = 3 } = {}) {
    const bans = [];
    let pageToken = '';
    let more = false;
    for (let page = 0; page < maxPages; page++) {
      const query = `?maxPageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const data = await this.request('GET', `/cloud/v2/universes/${this.universeId}/user-restrictions${query}`);
      for (const item of (data && data.userRestrictions) || []) {
        const ban = normalise(item);
        if (ban.banned && ban.userId) bans.push(ban);
      }
      pageToken = (data && data.nextPageToken) || '';
      if (!pageToken) break;
      more = page === maxPages - 1;
    }
    return { bans, more };
  }

  /** Sends an instruction to every running game server (kick, warn, announce, shutdown). */
  async publish(payload, universeId = this.universeId) {
    const message = JSON.stringify({ v: 1, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, ...payload });
    if (Buffer.byteLength(message) > 950) {
      throw new OpenCloudError('That text is too long to send to the game. Shorten it and try again.');
    }
    await this.request('POST', `/cloud/v2/universes/${universeId}:publishMessage`, { topic: TOPIC, message });
  }

  /**
   * Saves a value in one game's data store (creating it if missing).
   * The value is sent as a JSON text string, which Roblox stores as a string;
   * the game decodes it with HttpService:JSONDecode.
   */
  async setDataStoreText(universeId, dataStore, entryId, text) {
    const path = `/cloud/v2/universes/${universeId}/data-stores/${encodeURIComponent(dataStore)}/entries/${encodeURIComponent(entryId)}?allowMissing=true`;
    await this.request('PATCH', path, { value: String(text) });
  }

  /**
   * Saves a table (object) in one game's data store, the same shape the game
   * itself saves with SetAsync/UpdateAsync, so the game reads it as a table.
   */
  async setDataStoreValue(universeId, dataStore, entryId, value) {
    if (!value || typeof value !== 'object') throw new OpenCloudError('Only tables can be saved this way.');
    const path = `/cloud/v2/universes/${universeId}/data-stores/${encodeURIComponent(dataStore)}/entries/${encodeURIComponent(entryId)}?allowMissing=true`;
    await this.request('PATCH', path, { value });
  }

  /** Every entry ID in a data store (up to 500). The list only has IDs; read each with getDataStoreText. */
  async listDataStoreEntryIds(universeId, dataStore, { maxPages = 5 } = {}) {
    const ids = [];
    let pageToken = '';
    for (let page = 0; page < maxPages; page++) {
      const query = `?maxPageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const data = await this.request('GET', `/cloud/v2/universes/${universeId}/data-stores/${encodeURIComponent(dataStore)}/entries${query}`);
      for (const entry of (data && data.dataStoreEntries) || []) {
        const id = entry.id || String(entry.path || '').split('/').pop();
        if (id) ids.push(id);
      }
      pageToken = (data && data.nextPageToken) || '';
      if (!pageToken) break;
    }
    return ids;
  }

  async getDataStoreText(universeId, dataStore, entryId) {
    const data = await this.request('GET', `/cloud/v2/universes/${universeId}/data-stores/${encodeURIComponent(dataStore)}/entries/${encodeURIComponent(entryId)}`);
    return data ? data.value : null;
  }
}

module.exports = { OpenCloudClient, OpenCloudError, TOPIC, normalise };
