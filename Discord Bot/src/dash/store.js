'use strict';

/**
 * v36 dashboard extras (data/dashboard-extras.json): each account's own look and saved filters,
 * the team to-do list, saved replies, the team notice and the help setting.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { UserError } = require('../errors');

const THEMES = ['dark', 'light', 'system'];
const SIZES = ['s', 'm', 'l'];
const REPLY_KINDS = ['reason', 'dm', 'appeal'];
const newId = () => crypto.randomBytes(4).toString('hex');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pageName = (v) => (typeof v === 'string' && /^[a-z]{2,20}$/.test(v) ? v : null);
const pages = (list, max = 60) => (Array.isArray(list) ? [...new Set(list.map(pageName).filter(Boolean))].slice(0, max) : []);

const DEFAULT_PREFS = { theme: 'dark', accent: '', size: 'm', compact: false, navOrder: [], navHidden: [], navPinned: [], homeOrder: [], homeHidden: [], tabs: [], autoLock: 0, filters: [], noticeSeen: 0, avatar: 'none', status: '', statusText: '', starred: [], seenVersion: 0, contrast: false, easyFont: false, reduceMotion: false, tourDone: false };
const STATUSES = ['', 'available', 'busy', 'away'];

/** Checks and tidies what the page sends. Only known keys are kept. */
function cleanPrefs(p, old = DEFAULT_PREFS) {
  const x = { ...DEFAULT_PREFS, ...old };
  if (!p || typeof p !== 'object') return x;
  if ('theme' in p) x.theme = THEMES.includes(p.theme) ? p.theme : 'dark';
  if ('accent' in p) x.accent = /^#[0-9a-f]{6}$/i.test(String(p.accent)) ? String(p.accent).toLowerCase() : '';
  if ('size' in p) x.size = SIZES.includes(p.size) ? p.size : 'm';
  if ('compact' in p) x.compact = p.compact === true;
  if ('navOrder' in p) x.navOrder = pages(p.navOrder);
  if ('navHidden' in p) x.navHidden = pages(p.navHidden).filter((n) => n !== 'account' && n !== 'overview');
  if ('navPinned' in p) x.navPinned = pages(p.navPinned, 8);
  if ('homeOrder' in p) x.homeOrder = pages(p.homeOrder, 20);
  if ('homeHidden' in p) x.homeHidden = pages(p.homeHidden, 20);
  if ('tabs' in p) x.tabs = pages(p.tabs, 4);
  if ('autoLock' in p) x.autoLock = Math.max(0, Math.min(240, Math.floor(Number(p.autoLock) || 0)));
  if ('filters' in p) {
    x.filters = (Array.isArray(p.filters) ? p.filters : []).slice(0, 20).map((f) => ({
      id: /^[a-f0-9]{8}$/.test(String(f && f.id)) ? f.id : newId(),
      name: str(f && f.name, 40),
      form: ['alForm', 'histForm'].includes(f && f.form) ? f.form : null,
      fields: Object.fromEntries(Object.entries((f && f.fields) || {}).filter(([k, v]) => /^[a-zA-Z]{2,20}$/.test(k) && (typeof v === 'string' || typeof v === 'boolean')).slice(0, 15).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 80) : v])),
    })).filter((f) => f.name && f.form);
  }
  if ('tourDone' in p) x.tourDone = p.tourDone === true;
  if ('noticeSeen' in p) x.noticeSeen = Math.max(0, Number(p.noticeSeen) || 0);
  if ('avatar' in p) x.avatar = ['none', 'upload', 'roblox'].includes(p.avatar) ? p.avatar : 'none';
  if ('status' in p) x.status = STATUSES.includes(p.status) ? p.status : '';
  if ('statusText' in p) x.statusText = str(p.statusText, 60);
  if ('starred' in p) x.starred = (Array.isArray(p.starred) ? p.starred : []).filter((s) => s && /^\d{1,15}$/.test(String(s.id)) && /^[A-Za-z0-9_]{3,20}$/.test(String(s.name))).slice(0, 30).map((s) => ({ id: Number(s.id), name: String(s.name) }));
  if ('seenVersion' in p) x.seenVersion = Math.max(0, Math.floor(Number(p.seenVersion) || 0));
  for (const k of ['contrast', 'easyFont', 'reduceMotion']) if (k in p) x[k] = p[k] === true;
  if ('look' in p) x.look = cleanLook(p.look);
  return x;
}

/** v43 "Customise": every extra layout choice, checked so nothing odd gets saved. */
const HEX = (v) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : '');
const pick = (v, list, def) => (list.includes(v) ? v : def);
const num = (v, min, max, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const idList = (v, max = 60) => (Array.isArray(v) ? v : []).map((x) => String(x)).filter((x) => /^[a-z0-9-]{1,60}$/.test(x)).slice(0, max);
function cleanCss(css) {
  return String(css || '')
    .slice(0, 6000)
    .replace(/<\/?\s*style/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/expression\s*\(/gi, '(')
    .replace(/behavior\s*:/gi, 'x:')
    .replace(/javascript:/gi, '');
}
function cleanLook(l) {
  if (!l || typeof l !== 'object') return {};
  const out = {
    font: pick(l.font, ['system', 'rounded', 'serif', 'mono', 'readable'], 'system'),
    radius: num(l.radius, 0, 24, 12),
    gap: num(l.gap, 4, 32, 16),
    shadow: l.shadow === true,
    border: l.border !== false,
    width: pick(l.width, ['full', 'wide', 'narrow'], 'full'),
    columns: pick(String(l.columns), ['auto', '1', '2', '3'], 'auto'),
    sideWidth: pick(l.sideWidth, ['narrow', 'normal', 'wide'], 'normal'),
    sideRight: l.sideRight === true,
    autoHideSide: l.autoHideSide === true,
    bg: pick(l.bg, ['none', 'dots', 'grid', 'sunset', 'ocean', 'forest', 'candy', 'night'], 'none'),
    bgColor: HEX(l.bgColor),
    cardColor: HEX(l.cardColor),
    textColor: HEX(l.textColor),
    mutedColor: HEX(l.mutedColor),
    sideColor: HEX(l.sideColor),
    buttons: pick(l.buttons, ['rounded', 'pill', 'square'], 'rounded'),
    bigButtons: l.bigButtons === true,
    stripes: l.stripes === true,
    headings: pick(l.headings, ['normal', 'caps', 'small'], 'normal'),
    headerHide: (Array.isArray(l.headerHide) ? l.headerHide : []).filter((x) => ['search', 'bell', 'refresh', 'jump', 'title'].includes(x)),
    clock: l.clock === true,
    timeFormat: pick(String(l.timeFormat), ['24', '12'], '24'),
    toastPos: pick(l.toastPos, ['bottom', 'top'], 'bottom'),
    startPage: /^[a-z]{2,20}$/.test(String(l.startPage || '')) ? String(l.startPage) : '',
    greeting: typeof l.greeting === 'string' ? l.greeting.trim().slice(0, 80) : '',
    navLabels: {},
    navIcons: {},
    groupsCollapsed: (Array.isArray(l.groupsCollapsed) ? l.groupsCollapsed : []).map((x) => String(x).slice(0, 30)).slice(0, 12),
    cards: {},
    css: cleanCss(l.css),
  };
  for (const [k, v] of Object.entries(l.navLabels || {}).slice(0, 80)) if (/^[a-z]{2,20}$/.test(k) && typeof v === 'string' && v.trim()) out.navLabels[k] = v.trim().slice(0, 30);
  const firstSymbol = (v) => {
    try { return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(v)][0].segment.slice(0, 16); } catch { return [...v].slice(0, 2).join(''); }
  };
  for (const [k, v] of Object.entries(l.navIcons || {}).slice(0, 80)) if (/^[a-z]{2,20}$/.test(k) && typeof v === 'string' && v.trim()) out.navIcons[k] = firstSymbol(v.trim());
  for (const [page, c] of Object.entries(l.cards || {}).slice(0, 60)) {
    if (!/^[a-z]{2,20}$/.test(page) || !c || typeof c !== 'object') continue;
    out.cards[page] = { order: idList(c.order), hidden: idList(c.hidden), collapsed: idList(c.collapsed) };
  }
  return out;
}

class DashExtras {
  constructor(file = path.join(DATA_DIR, 'dashboard-extras.json')) {
    this.file = file;
    const saved = readJson(file, {}) || {};
    this.prefs = saved.prefs && typeof saved.prefs === 'object' ? saved.prefs : {};
    this.todos = Array.isArray(saved.todos) ? saved.todos : [];
    this.replies = Array.isArray(saved.replies) ? saved.replies : [];
    this.notice = saved.notice && typeof saved.notice === 'object' ? saved.notice : { text: '', at: 0, by: '' };
    this.helpForStaff = saved.helpForStaff === true;
    this.notes = saved.notes && typeof saved.notes === 'object' ? saved.notes : {}; // private notepad per account
    this.links = Array.isArray(saved.links) ? saved.links : []; // "Useful links" on the home page (owner)
    this.loginMessage = typeof saved.loginMessage === 'string' ? saved.loginMessage : '';
    this.comments = saved.comments && typeof saved.comments === 'object' ? saved.comments : {}; // "appeal:3" -> [{ id, by, at, text }]
    this.usage = saved.usage && typeof saved.usage === 'object' ? saved.usage : {}; // name -> { 'YYYY-MM-DD': [UK hours used] }
  }

  save() {
    this.todos = this.todos.filter((t) => !t.done || t.doneAt > Date.now() - 30 * 86_400_000).slice(-300);
    const cut = new Date(Date.now() - 70 * 86_400_000).toISOString().slice(0, 10);
    for (const days of Object.values(this.usage)) for (const d of Object.keys(days)) if (d < cut) delete days[d];
    writeJson(this.file, { prefs: this.prefs, todos: this.todos, replies: this.replies, notice: this.notice, helpForStaff: this.helpForStaff, notes: this.notes, links: this.links, loginMessage: this.loginMessage, comments: this.comments, usage: this.usage });
  }

  prefsOf(name) {
    return { ...DEFAULT_PREFS, ...(this.prefs[String(name).toLowerCase()] || {}) };
  }

  setPrefs(name, p) {
    const key = String(name).toLowerCase();
    this.prefs[key] = cleanPrefs(p, this.prefs[key] || DEFAULT_PREFS);
    this.save();
    return this.prefs[key];
  }

  resetPrefs(name) {
    delete this.prefs[String(name).toLowerCase()];
    this.save();
    return { ...DEFAULT_PREFS };
  }

  forgetAccount(name) {
    delete this.prefs[String(name).toLowerCase()];
    delete this.notes[String(name).toLowerCase()];
    this.save();
  }

  setNotes(name, text) {
    this.notes[String(name).toLowerCase()] = String(text || '').slice(0, 20_000);
    this.save();
  }

  setLinks(list) {
    const clean = (Array.isArray(list) ? list : []).slice(0, 12).map((l) => ({ label: str(l && l.label, 40), url: str(l && l.url, 300) })).filter((l) => l.label || l.url);
    for (const l of clean) {
      if (!l.label || !l.url) throw new UserError('Each link needs a name and an address.');
      if (!/^https:\/\/[^\s<>"]+$/i.test(l.url)) throw new UserError(`"${l.label}" needs an address starting with https://`);
    }
    this.links = clean;
    this.save();
    return clean;
  }

  /** Notes that this account used the dashboard this hour (UK time). Saves only when it's a new hour. */
  markActive(name, now = Date.now()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    const hour = Number(parts.hour);
    const key = String(name).toLowerCase();
    const days = (this.usage[key] = this.usage[key] || {});
    const hours = (days[day] = days[day] || []);
    if (hours.includes(hour)) return false;
    hours.push(hour);
    this.save();
    return true;
  }

  // -------- staff comments on appeals, bug reports and tickets (never sent to Discord)
  commentsOf(kind, id) {
    return this.comments[`${kind}:${id}`] || [];
  }

  addComment(kind, id, text, by) {
    const t = str(text, 1000);
    if (!t) throw new UserError('Type a comment.');
    const key = `${kind}:${id}`;
    const list = (this.comments[key] = this.comments[key] || []);
    if (list.length >= 200) throw new UserError('That has 200 comments already.');
    const item = { id: newId(), by: String(by), at: Date.now(), text: t };
    list.push(item);
    this.save();
    return item;
  }

  removeComment(kind, id, commentId, by, isOwner) {
    const list = this.commentsOf(kind, id);
    const i = list.findIndex((c) => c.id === String(commentId));
    if (i < 0) throw new UserError('That comment was already removed.');
    if (!isOwner && list[i].by.toLowerCase() !== String(by).toLowerCase()) throw new UserError('You can only remove your own comments.');
    list.splice(i, 1);
    this.save();
  }

  setLoginMessage(text) {
    this.loginMessage = str(text, 200);
    this.save();
    return this.loginMessage;
  }

  // -------- to-do list
  addTodo({ text, who, due }, by) {
    const t = str(text, 200);
    if (!t) throw new UserError('Type what needs doing.');
    if (this.todos.filter((x) => !x.done).length >= 200) throw new UserError('There are already 200 things to do. Tick some off first!');
    const dueAt = due ? Date.parse(String(due)) : NaN;
    const item = { id: newId(), text: t, who: str(who, 40), due: Number.isFinite(dueAt) ? dueAt : null, done: false, by: String(by), at: Date.now() };
    this.todos.push(item);
    this.save();
    return item;
  }

  todo(id) {
    const t = this.todos.find((x) => x.id === String(id));
    if (!t) throw new UserError('That task was removed.');
    return t;
  }

  // -------- saved replies (shared by everyone)
  addReply({ kind, text }, by) {
    if (!REPLY_KINDS.includes(kind)) throw new UserError('Pick what the reply is for.');
    const t = str(text, 900);
    if (!t) throw new UserError('Type the reply.');
    if (this.replies.length >= 150) throw new UserError('You can keep up to 150 saved replies.');
    if (this.replies.some((r) => r.kind === kind && r.text.toLowerCase() === t.toLowerCase())) throw new UserError('That one is already saved.');
    const item = { id: newId(), kind, text: t, by: String(by), at: Date.now() };
    this.replies.push(item);
    this.save();
    return item;
  }

  removeReply(id) {
    const i = this.replies.findIndex((r) => r.id === String(id));
    if (i < 0) throw new UserError('That reply was already removed.');
    this.replies.splice(i, 1);
    this.save();
  }

  setNotice(text, by) {
    const t = str(text, 600);
    this.notice = t ? { text: t, at: Date.now(), by: String(by) } : { text: '', at: Date.now(), by: String(by) };
    this.save();
    return this.notice;
  }
}

module.exports = { DashExtras, cleanPrefs, DEFAULT_PREFS, REPLY_KINDS };
