'use strict';

/**
 * Dashboard security:
 *  - Two-step login: a 6-digit code from an authenticator app (TOTP, RFC 6238),
 *    plus 8 one-time backup codes.
 *  - Known devices: a long-lived random cookie per browser, so a login from a
 *    new device can be noticed and announced.
 * Saved in data/dashboard-security.json (codes are only kept as hashes).
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { UserError } = require('../errors');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** The 6-digit code for a secret at a time step. */
function totp(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const n = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/** Does the code match now (allowing 30 seconds either side for clock drift)? Returns the step used, or null. */
function checkTotp(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const step = Math.floor(now / 30_000);
  for (const s of [step, step - 1, step + 1]) {
    const want = totp(secret, s);
    if (crypto.timingSafeEqual(Buffer.from(want), Buffer.from(c))) return s;
  }
  return null;
}

const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const backupCode = () => {
  const raw = crypto.randomBytes(5).toString('hex'); // 10 characters
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
};

/** Short, friendly description of a browser from its User-Agent. */
function deviceName(ua) {
  const s = String(ua || '');
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Macintosh|Mac OS X/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows' : /CrOS/.test(s) ? 'Chromebook' : /Linux/.test(s) ? 'Linux' : 'Unknown device';
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /CriOS|Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'browser';
  return `${browser} on ${os}`;
}

class SecurityStore {
  constructor(file = path.join(DATA_DIR, 'dashboard-security.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.data = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  save() {
    writeJson(this.file, this.data);
  }

  rec(name) {
    const k = String(name).toLowerCase();
    if (!this.data[k]) this.data[k] = { devices: [] };
    if (!Array.isArray(this.data[k].devices)) this.data[k].devices = [];
    return this.data[k];
  }

  hasTwoStep(name) {
    const r = this.data[String(name).toLowerCase()];
    return Boolean(r && r.secret);
  }

  /** Starts setting up two-step login: a new secret, not switched on until a code is confirmed. */
  begin(name) {
    const r = this.rec(name);
    r.pendingSecret = base32Encode(crypto.randomBytes(20));
    r.pendingAt = Date.now();
    this.save();
    return r.pendingSecret;
  }

  /** Confirms set-up with a code from the app. Returns the backup codes (shown once). */
  confirm(name, code, now = Date.now()) {
    const r = this.rec(name);
    if (!r.pendingSecret || now - (r.pendingAt || 0) > 30 * 60_000) throw new UserError('Start again: press "Turn on two-step login".');
    const step = checkTotp(r.pendingSecret, code, now);
    if (step === null) throw new UserError("That code isn't right. Check the time on your phone is set automatically, and type the newest code.");
    r.secret = r.pendingSecret;
    r.lastStep = step;
    r.enabledAt = now;
    delete r.pendingSecret;
    delete r.pendingAt;
    const codes = Array.from({ length: 8 }, backupCode);
    r.backup = codes.map(sha);
    this.save();
    return codes;
  }

  /** Checks a login code (or a backup code, which then can't be used again). */
  verify(name, code, now = Date.now()) {
    const r = this.data[String(name).toLowerCase()];
    if (!r || !r.secret) return { ok: true };
    const c = String(code || '').trim().toLowerCase();
    if (/^[0-9a-f]{5}-?[0-9a-f]{5}$/.test(c)) {
      const h = sha(c.includes('-') ? c : `${c.slice(0, 5)}-${c.slice(5)}`);
      const i = (r.backup || []).indexOf(h);
      if (i === -1) return { ok: false };
      r.backup.splice(i, 1);
      this.save();
      return { ok: true, usedBackup: true, backupLeft: r.backup.length };
    }
    const step = checkTotp(r.secret, c, now);
    if (step === null || step <= (r.lastStep || 0)) return { ok: false }; // each code works once
    r.lastStep = step;
    this.save();
    return { ok: true };
  }

  newBackupCodes(name) {
    const r = this.rec(name);
    if (!r.secret) throw new UserError('Two-step login is off.');
    const codes = Array.from({ length: 8 }, backupCode);
    r.backup = codes.map(sha);
    this.save();
    return codes;
  }

  backupLeft(name) {
    const r = this.data[String(name).toLowerCase()];
    return r && r.secret ? (r.backup || []).length : 0;
  }

  turnOff(name) {
    const r = this.rec(name);
    delete r.secret;
    delete r.backup;
    delete r.lastStep;
    delete r.enabledAt;
    delete r.pendingSecret;
    this.save();
  }

  /** Remembers a browser. Returns true the first time it's seen for this account. */
  noteDevice(name, deviceId, label, now = Date.now()) {
    if (!deviceId) return false;
    const r = this.rec(name);
    const h = sha(deviceId).slice(0, 32);
    const known = r.devices.find((d) => d.id === h);
    if (known) {
      known.lastSeen = now;
      known.label = label;
      this.save();
      return false;
    }
    r.devices.push({ id: h, label, first: now, lastSeen: now });
    r.devices = r.devices.sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 30);
    this.save();
    return true;
  }

  forgetAccount(name) {
    delete this.data[String(name).toLowerCase()];
    this.save();
  }
}

/** otpauth:// link for authenticator apps (also opens iPhone Passwords when tapped). */
function otpauthUrl(secret, account, issuer) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

module.exports = { SecurityStore, totp, checkTotp, base32Encode, base32Decode, otpauthUrl, deviceName };
