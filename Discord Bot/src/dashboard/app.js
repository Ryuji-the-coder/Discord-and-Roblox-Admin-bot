'use strict';

// Staff dashboard page. All text from the server is put on the page with
// textContent (never as HTML), so names and reasons can't inject code.

const $ = (id) => document.getElementById(id);
let currentUser = null; // the Roblox username shown in the Players section
let currentUserId = null;
let me = null; // the logged-in dashboard account: { name, perms, owner }
let toastTimer = null;
let overviewData = null;
let autoTimer = null;

// ---------------------------------------------------------------- helpers

// The Discord server picked at the top of the menu ('' = the main server).
let pickedServer = '';
try {
  pickedServer = localStorage.getItem('dashServer') || '';
} catch {
  pickedServer = '';
}

// When they last touched the page (for the "log out after a while" setting).
let lastInput = Date.now();
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });

async function api(path, body) {
  const headers = { 'X-Idle': String(Math.max(0, Math.round((Date.now() - lastInput) / 1000))) };
  if (pickedServer) headers['X-Server'] = pickedServer;
  const options = body === undefined
    ? { credentials: 'same-origin', headers }
    : { method: 'POST', credentials: 'same-origin', headers: { ...headers, 'Content-Type': 'application/json', 'X-Dashboard': '1' }, body: JSON.stringify(body) };
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/login')) {
    showLogin();
    if (data.idle) $('loginError').textContent = data.error;
    throw new Error('Please log in.');
  }
  if (res.status === 403 && data.mustChange) {
    showMustChange();
    throw new Error(data.error || 'Choose your own password first.');
  }
  if (res.status === 403 && data.need2fa && path !== '/api/overview') {
    $('need2faNote').hidden = false;
    // Only move to My account once: background refreshes must not keep jumping back to the top
    // (on iPhone that stopped people scrolling down to set up two-step login).
    if (currentPage !== 'account') showPage('account');
    const quiet = new Error(data.error || 'Turn on two-step login first.');
    quiet.quiet = true;
    throw quiet;
  }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function toast(message, ok = true) {
  // While two-step login still needs setting up, the note on My account already says so
  if (!ok && /^Turn on two-step login first/.test(String(message)) && !$('need2faNote').hidden) return;
  const t = $('toast');
  t.textContent = message;
  t.className = `toast ${ok ? 'ok' : 'bad'}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ok ? 6000 : 12000);
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function fillList(list, items, render, emptyText) {
  list.replaceChildren();
  if (!items.length) {
    list.append(el('li', emptyText, 'empty'));
    return;
  }
  for (const item of items) list.append(render(item));
}

const when = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const num = (n) => (typeof n === 'number' ? n.toLocaleString('en-GB') : '–');
const store = {
  get(k, fallback) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // private browsing: not remembered
    }
  },
};

function showLogin() {
  $('app').hidden = true;
  $('setup').hidden = true;
  $('login').hidden = false;
  $('loginForm').hidden = false;
  $('mustChangeForm').hidden = true;
  $('password').focus();
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = null;
}

/** After logging in with a temporary password: the only thing they can do is choose their own. */
function showMustChange() {
  $('app').hidden = true;
  $('setup').hidden = true;
  $('login').hidden = false;
  $('loginForm').hidden = true;
  $('mustChangeForm').hidden = false;
  $('mcError').textContent = '';
  $('mcPass').focus();
}

/** The welcome message with a temporary password, ready to send by email, Messages, WhatsApp... */
function welcomeText(w) {
  const until = new Date(w.until).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const place = w.group || 'group';
  return [
    w.reset ? `Hi ${w.name}, here are your new login details for the ${place} staff dashboard:` : `Hi ${w.name}, welcome to the ${place} staff dashboard! Here are your login details:`,
    '',
    `Username: ${w.name}`,
    `Password: ${w.password}`,
    `Dashboard link: ${w.link}`,
    '',
    `This is a temporary password. When you log in, you'll be asked to choose your own straight away. It stops working on ${until}, so please log in before then.`,
    ...(w.require2fa ? ['', 'You also need to turn on two-step login. Before you log in, install an authenticator app on your phone, such as Microsoft Authenticator or Google Authenticator. The dashboard will show you a code to scan with it.'] : []),
    '',
    "Please don't share these details with anyone.",
  ].join('\n');
}
function showWelcome(w) {
  const old = document.getElementById('welcomeBox');
  if (old) old.remove();
  const wrap = el('div', '', 'jump');
  wrap.id = 'welcomeBox';
  const box = el('div', '', 'jump-box ask-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', `Login details for ${w.name}`);
  const text = el('textarea');
  text.rows = 12;
  text.value = welcomeText(w);
  text.setAttribute('aria-label', 'Welcome message');
  const subject = w.reset ? 'Your new staff dashboard login' : 'Welcome to the staff dashboard';
  const row = el('div', '', 'buttons spaced');
  const mkBtn = (label, cls, fn) => {
    const b = el('button', label, cls);
    b.type = 'button';
    b.addEventListener('click', fn);
    row.append(b);
    return b;
  };
  if (navigator.share) {
    mkBtn('Share…', 'primary', () => navigator.share({ title: subject, text: text.value }).catch(() => {}));
  }
  mkBtn('Email', navigator.share ? '' : 'primary', () => {
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.value)}`;
  });
  mkBtn('Copy', '', async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      toast('Copied. Paste it into an email or message.', true);
    } catch {
      text.select();
      toast('Select all and copy it.', false);
    }
  });
  mkBtn('Done', '', () => {
    if (window.confirm("Have you sent it? The temporary password won't be shown again (you can always send new login details).")) wrap.remove();
  });
  const warn = w.linkIsLocal ? el('p', "Heads up: the dashboard link is this computer's own address, so it only works here. Put your Tailscale address in DASHBOARD_URL in settings.txt.", 'warn-text small') : null;
  box.append(el('h3', `Send ${w.name} their login details`), el('p', 'You can change the message before sending. The password is only shown this once.', 'muted small'), text, ...(warn ? [warn] : []), row);
  wrap.append(box);
  document.body.append(wrap);
  text.focus();
}

function setImage(img, url) {
  if (!url) {
    img.hidden = true;
    return;
  }
  img.onerror = () => { img.hidden = true; };
  img.onload = () => { img.hidden = false; };
  img.src = url;
}

async function loadBranding() {
  try {
    const b = await api('/api/branding');
    $('loginName').textContent = b.name;
    $('sideName').textContent = b.name;
    document.title = `${b.name} · Staff dashboard`;
    for (const id of ['loginIcon', 'heroIcon', 'sideIcon', 'setupIcon']) setImage($(id), b.icon);
    setImage($('loginPhoto'), b.photo);
    setImage($('setupPhoto'), b.photo);
    setImage($('heroPhoto'), b.photo);
    $('loginMessage').hidden = !b.loginMessage;
    $('loginMessage').textContent = b.loginMessage || '';
  } catch {
    // pictures are optional
  }
}

/** Runs a loader for a button, disabling it while it works, and shows errors. */
function loader(buttonId, fn) {
  const b = $(buttonId);
  b.type = 'button';
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (err) {
      toast(err.message, false);
    } finally {
      b.disabled = false;
    }
  });
}

// ---------------------------------------------------------------- sections (sidebar)

const PAGE_TITLES = {
  search: 'Search',
  botlog: 'Bot log',
  adminlog: 'Admin log',
  system: 'System',
  gametools: 'Game editors',
  cafe: 'Cafe',
  handbook: 'Handbook & feedback',
  teamspace: 'Team space',
  toolbox: 'Toolbox',
  analytics: 'Analytics',
  customise: 'Customise',
  hub: 'Staff hub',
  overview: 'Overview',
  players: 'Players',
  group: 'Group & ranks',
  game: 'Games & servers',
  quiz: 'Quiz Centre',
  sessions: 'Shifts & training',
  addons: 'Add-ons',
  activity: 'Staff activity',
  apps: 'Applications & tickets',
  points: 'Cafe points',
  mods: 'In-game moderators',
  announce: 'Announcements',
  moderation: 'Moderation',
  discord: 'Discord',
  records: 'Lists & records',
  staff: 'Staff accounts',
  account: 'My account',
  profile: 'Staff profiles',
  promotions: 'Promotion requests',
  team: 'Team',
  todo: 'Team to-do',
  calendar: 'Calendar',
  trends: 'Trends',
  help: 'Help guide',
  appeals: 'Ban appeals',
  approvals: 'Approvals',
  bugs: 'Bug reports',
  partners: 'Partners',
  training: 'Staff training',
  stats: 'Stats',
};
const loadedOnce = new Set();
// Pages that show the picked Discord server.
const SERVER_PAGES = new Set(['addons', 'discord', 'announce', 'activity', 'apps']);
let pickedServerName = '';
let serverInfo = null;

/** Fills the server picker (admins only, when more than one server is switched on). */
async function loadServerPicker() {
  if (!can('accounts')) {
    $('serverPick').hidden = true;
    $('serverSwap').hidden = true;
    document.body.classList.remove('in-extra-server');
    pickedServer = '';
    pickedServerName = '';
    return;
  }
  serverInfo = await api('/api/servers');
  const on = serverInfo.servers.filter((x) => x.enabled);
  if (!on.some((x) => x.id === pickedServer && !x.main)) setPickedServer('', false);
  $('serverPick').hidden = on.length < 2;
  $('serverSelect').replaceChildren(...on.map((x) => Object.assign(el('option', x.name), { value: x.main ? '' : x.id })));
  $('serverSelect').value = pickedServer;
  const picked = on.find((x) => (x.main ? '' : x.id) === pickedServer);
  pickedServerName = on.length > 1 && picked ? picked.name : '';
  drawServerSwap();
}

/** The server button at the top (v45): one tap swaps to the next switched-on server. */
function drawServerSwap() {
  const on = serverInfo ? serverInfo.servers.filter((x) => x.enabled) : [];
  const btn = $('serverSwap');
  btn.hidden = on.length < 2 || !can('accounts');
  const cur = on.find((x) => (x.main ? '' : x.id) === pickedServer) || on[0];
  document.body.classList.toggle('in-extra-server', Boolean(cur && !cur.main && !btn.hidden));
  if (btn.hidden || !cur) return;
  const next = on[(on.indexOf(cur) + 1) % on.length];
  $('serverSwapName').textContent = cur.name;
  // Short name for phones: "Main", or what's left after the main server's name ("My Group HR" -> "HR")
  const mainName = (on.find((x) => x.main) || {}).name || '';
  const rest = !cur.main && mainName && cur.name.toLowerCase().startsWith(mainName.toLowerCase()) ? cur.name.slice(mainName.length).replace(/^[\s\-:|·]+/, '') : '';
  $('serverSwapShort').textContent = cur.main ? 'Main' : (rest || cur.name).slice(0, 12);
  btn.title = `Showing ${cur.name}. Tap to switch to ${next.name}.`;
  btn.setAttribute('aria-label', btn.title);
}

function swapServer() {
  const on = serverInfo ? serverInfo.servers.filter((x) => x.enabled) : [];
  if (on.length < 2) return;
  const cur = on.find((x) => (x.main ? '' : x.id) === pickedServer) || on[0];
  const next = on[(on.indexOf(cur) + 1) % on.length];
  setPickedServer(next.main ? '' : next.id);
  $('serverSelect').value = pickedServer;
  toast(`Now showing ${next.name}. Add-ons, Discord, Announcements, Activity and Applications use this server.`);
}

function setPickedServer(id, reload = true) {
  pickedServer = id || '';
  try {
    if (pickedServer) localStorage.setItem('dashServer', pickedServer);
    else localStorage.removeItem('dashServer');
  } catch {
    // remembering it is optional
  }
  if (!reload) return;
  for (const p of SERVER_PAGES) loadedOnce.delete(p);
  const on = serverInfo ? serverInfo.servers.filter((x) => x.enabled) : [];
  const picked = on.find((x) => (x.main ? '' : x.id) === pickedServer);
  pickedServerName = on.length > 1 && picked ? picked.name : '';
  drawServerSwap();
  const current = (document.querySelector('.page:not([hidden])') || {}).dataset;
  if (current && current.page) showPage(current.page, { push: false });
}

function pageAllowed(page) {
  const btn = document.querySelector(`#nav [data-page="${page}"]`);
  return Boolean(btn) && !btn.hidden;
}

let currentPage = null;
function showPage(page, { push = true } = {}) {
  if (!PAGE_TITLES[page] || !pageAllowed(page)) page = 'overview';
  const changed = page !== currentPage;
  currentPage = page;
  for (const s of document.querySelectorAll('.page')) s.hidden = s.dataset.page !== page;
  for (const b of document.querySelectorAll('#nav [data-page]')) b.classList.toggle('active', b.dataset.page === page);
  $('pageTitle').textContent = PAGE_TITLES[page];
  if (SERVER_PAGES.has(page) && pickedServerName) $('pageTitle').append(el('span', pickedServerName, 'server-tag'));
  document.body.classList.remove('nav-open');
  $('scrim').hidden = true;
  if (push && location.hash !== `#${page}`) history.replaceState(null, '', `#${page}`);
  if (changed) window.scrollTo(0, 0);
  if (page === 'overview' && chartDays) drawChart(chartDays);
  syncTabbar(page);
  if (!loadedOnce.has(page)) {
    loadedOnce.add(page);
    onFirstVisit(page).catch((err) => toast(err.message, false));
  } else if (EVERY_VISIT[page]) {
    EVERY_VISIT[page]().catch((err) => toast(err.message, false)); // these change when add-ons are switched on and off
  }
  // The newer pages and cards (features.js, personal.js) load fresh on every visit.
  if (window.FEATURES) window.FEATURES.visit(page).catch((err) => toast(err.message, false));
  if (window.PERSONAL) window.PERSONAL.visit(page).catch((err) => toast(err.message, false));
  if (window.BIG) window.BIG.visit(page).catch((err) => toast(err.message, false));
  if (window.TEAM) window.TEAM.visit(page).catch((err) => toast(err.message, false));
  if (window.CUSTOM) window.CUSTOM.visit(page).catch((err) => toast(err.message, false));
  if (window.SEARCH) window.SEARCH.visit(page);
  if (window.BOTLOG) window.BOTLOG.visit(page);
}

const EVERY_VISIT = { adminlog: () => Promise.all([loadAdminLog(), loadOwnerTools().catch(() => {})]), addons: () => loadAddons(), activity: () => loadStaffActivity(), apps: () => loadApps() };

async function onFirstVisit(page) {
  if (page === 'adminlog') await Promise.all([loadAdminLog(), loadOwnerTools().catch(() => {})]);
  if (page === 'group') await loadGroup();
  if (page === 'game') {
    await loadGames();
    await loadLive().catch((err) => { $('liveSummary').textContent = err.message; });
  }
  if (page === 'discord' || page === 'announce') await loadDiscord();
  if (page === 'account') await Promise.all([loadSessions(), loadIconBox().catch(() => {})]);
  if (page === 'quiz') await loadQuiz();
  if (page === 'addons') await loadAddons();
  if (page === 'activity') await loadStaffActivity();
  if (page === 'apps') await loadApps();
  if (page === 'sessions') await loadSessionsPage();
  if (page === 'moderation' && (can('strikes') || can('lists'))) await loadWatchlist();
  if (page === 'staff' && can('accounts')) await loadActivity();
}

// ---------------------------------------------------------------- permissions

let PERMS = []; // [{ key, label }] from the server
let PRESETS = {};
let ACTION_PERM = {};
const can = (perm) => Boolean(me && (perm === 'owner' ? me.owner : me.perms && me.perms.includes(perm)));

const ukWhen = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function accessSummary(a) {
  if (!a.enabled) return 'Switched off';
  if (a.disableAt) return `${accessSummary({ ...a, disableAt: null })} · switches off ${ukWhen(a.disableAt)}`;
  if (a.perms.length === PERMS.length) return 'Full access';
  if (!a.perms.length) return 'Lookups only';
  return `${a.perms.length} of ${PERMS.length} permissions`;
}

function presetName(perms) {
  const same = (list) => list.length === perms.length && list.every((k) => perms.includes(k));
  if (same(PRESETS.full || [])) return 'full';
  if (same(PRESETS.moderator || [])) return 'moderator';
  if (same(PRESETS.helper || [])) return 'helper';
  if (!perms.length) return 'none';
  return 'custom';
}

// Buttons that only make sense for the player on screen (e.g. "Remove from watchlist" only if they're on it).
let playerToggles = null;
function applyPlayerToggles() {
  const watchBtn = document.querySelector('#player [data-action="watch"]');
  if (watchBtn) watchBtn.textContent = playerToggles && playerToggles.watching ? 'Change watchlist reason' : 'Add to watchlist';
  if (!playerToggles) return;
  for (const [action, show] of Object.entries(playerToggles)) {
    const b = document.querySelector(`#player [data-action="${action}"]`);
    if (b && can(ACTION_PERM[action])) b.hidden = !show;
  }
  for (const row of document.querySelectorAll('#player .buttons:not(.tight)')) row.hidden = ![...row.querySelectorAll('button')].some((b) => !b.hidden);
}

function applyPermissions() {
  setTimeout(syncTabbar, 0);
  for (const b of document.querySelectorAll('[data-action]')) {
    const needed = ACTION_PERM[b.dataset.action];
    b.hidden = !needed || !can(needed);
  }
  for (const node of document.querySelectorAll('[data-perm]')) {
    node.hidden = !node.dataset.perm.split(' ').some((p) => can(p));
  }
  // Hide a rank picker or ban-length picker when its buttons are hidden.
  $('aRank').hidden = !can('ranks');
  $('aTempHours').hidden = !can('groupban');
  $('aHours').hidden = !can('gameban');
  // Hide a group of player buttons, its heading and its fields when none of its buttons are allowed.
  for (const row of document.querySelectorAll('#player .buttons:not(.tight)')) row.hidden = ![...row.querySelectorAll('button')].some((b) => !b.hidden);
  for (const heading of document.querySelectorAll('#player h4')) {
    if (heading.closest('[data-perm]') || heading.closest('.two-col')) continue;
    const group = [];
    for (let n = heading.nextElementSibling; n && n.tagName !== 'H4' && !n.dataset.perm && !n.classList.contains('two-col'); n = n.nextElementSibling) group.push(n);
    const rows = group.filter((n) => n.classList.contains('buttons'));
    if (!rows.length) continue;
    const show = rows.some((r) => !r.hidden);
    heading.hidden = !show;
    for (const n of group) if (!n.classList.contains('buttons')) n.hidden = !show;
  }
  applyPlayerToggles();
}

// ---------------------------------------------------------------- staff accounts

let accountRules = {};
let rulesWired = false;
function wireRules() {
  if (rulesWired) return;
  rulesWired = true;
  $('welcomeAll').addEventListener('click', async () => {
    if (!window.confirm('Show the "Make it yours" welcome setup to every staff account the next time they open the dashboard?')) return;
    try {
      const r = await api('/api/accounts', { op: 'welcomeall' });
      toast(r.message, true);
    } catch (err) { toast(err.message, false); }
  });
  $('ruleShowDiscord').addEventListener('change', async () => {
    const box = $('ruleShowDiscord');
    try {
      const r = await api('/api/accounts', { op: 'rules', discordFollowsTicks: $('ruleDiscordTicks').checked, showDiscordCommands: box.checked });
      toast(r.message, true);
      loadAccounts();
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, false);
    }
  });
  $('ruleDiscordTicks').addEventListener('change', async () => {
    const box = $('ruleDiscordTicks');
    try {
      const r = await api('/api/accounts', { op: 'rules', discordFollowsTicks: box.checked, showDiscordCommands: box.checked && $('ruleShowDiscord').checked });
      toast(r.message, true);
      loadAccounts();
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, false);
    }
  });
}

function accessEditor(a, close) {
  const box = el('div', '', 'access-editor');
  const onRow = el('label', '', 'switch-row');
  const on = document.createElement('input');
  on.type = 'checkbox';
  on.checked = a.enabled;
  on.className = 'acc-enabled';
  onRow.append(on, el('span', 'Can log in to the dashboard'));
  box.append(onRow);

  // Time limit: switch the account off automatically at a date and time (UK time)
  const limitRow = el('div', '', 'limit-row');
  const limitOn = document.createElement('input');
  limitOn.type = 'checkbox';
  limitOn.className = 'acc-limit-on';
  limitOn.checked = Boolean(a.disableAt);
  const limitLabel = el('label', '', 'switch-row');
  limitLabel.append(limitOn, el('span', 'Switch this account off automatically on:'));
  const when = document.createElement('input');
  when.type = 'datetime-local';
  when.className = 'acc-limit-when';
  when.setAttribute('aria-label', 'Date and time to switch the account off');
  const toLocalInput = (ms) => {
    const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
    return d.toISOString().slice(0, 16);
  };
  when.min = toLocalInput(Date.now() + 2 * 60_000);
  when.value = a.disableAt ? toLocalInput(a.disableAt) : toLocalInput(Date.now() + 7 * 86_400_000).slice(0, 11) + '23:59';
  const limitNote = el('p', '', 'muted small');
  const showLimit = () => {
    const usable = on.checked;
    limitOn.disabled = !usable;
    when.hidden = !(usable && limitOn.checked);
    limitNote.textContent = !usable ? '' : limitOn.checked ? "They're logged out and can't log in from then. Tick \"Can log in\" again later to give access back." : '';
  };
  limitOn.addEventListener('change', showLimit);
  on.addEventListener('change', showLimit);
  limitRow.append(limitLabel, when, limitNote);
  box.append(limitRow);
  showLimit();

  const presets = el('div', '', 'buttons presets');
  presets.append(el('span', 'Quick pick:', 'muted small'));
  const checks = [];
  const pick = (list) => { for (const c of checks) c.checked = list.includes(c.value); };
  for (const [key, label] of [['full', 'Full access'], ['moderator', 'Moderator'], ['helper', 'Helper'], ['none', 'None']]) {
    const b = el('button', label);
    b.type = 'button';
    b.addEventListener('click', () => pick(key === 'none' ? [] : PRESETS[key] || []));
    presets.append(b);
  }
  box.append(presets);

  const robloxRow = el('p', a.roblox ? `Roblox: ${a.roblox.name} (proven) ` : 'Roblox: not linked yet. They link it themselves in My account.', 'small acc-roblox');
  let dropRoblox = false;
  if (a.roblox) {
    const drop = el('button', 'Remove', 'warn');
    drop.type = 'button';
    drop.addEventListener('click', () => {
      dropRoblox = true;
      robloxRow.replaceChildren(document.createTextNode('Roblox: will be removed when you press Save access.'));
    });
    robloxRow.append(drop);
  }
  box.append(robloxRow);
  // v48: short menu (pages shown in their menu; their permissions don't change)
  if (!a.owner) {
    const m = el('details', '', 'short-menu');
    m.append(el('summary', a.menu ? `Short menu: ${a.menu.length} pages` : 'Short menu: off (they see every page they can use)'));
    m.append(el('p', 'Pick the pages their menu shows. Overview, Search, My account, Customise and Help are always there, and they can still tap "Show all pages". This doesn\'t change what they\'re allowed to do.', 'muted small'));
    const grid = el('div', '', 'menu-grid');
    const boxes = [];
    for (const b of document.querySelectorAll('#nav button[data-page]')) {
      const page = b.dataset.page;
      if (['overview', 'search', 'account', 'help', 'customise'].includes(page)) continue;
      const name = b.dataset.origLabel || [...b.childNodes].filter((n) => !(n.classList && (n.classList.contains('ico') || n.classList.contains('nav-badge')))).map((n) => n.textContent).join('').trim();
      const lab = el('label', '', 'switch-row small');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = page;
      cb.checked = Boolean(a.menu && a.menu.includes(page));
      boxes.push(cb);
      lab.append(cb, document.createTextNode(` ${name}`));
      grid.append(lab);
    }
    m.append(grid);
    const mb = el('div', '', 'buttons');
    const mSave = el('button', 'Save short menu', 'primary');
    mSave.type = 'button';
    mSave.addEventListener('click', async () => {
      try {
        const r = await api('/api/accounts', { op: 'menu', name: a.name, pages: boxes.filter((x) => x.checked).map((x) => x.value) });
        toast(r.message, true);
        loadAccounts();
      } catch (err) { toast(err.message, false); }
    });
    mb.append(mSave);
    if (a.menu) {
      const mOff = el('button', 'Full menu again');
      mOff.type = 'button';
      mOff.addEventListener('click', async () => {
        try {
          const r = await api('/api/accounts', { op: 'menu', name: a.name, pages: null });
          toast(r.message, true);
          loadAccounts();
        } catch (err) { toast(err.message, false); }
      });
      mb.append(mOff);
    }
    m.append(mb);
    box.append(m);
  }
  // v48: their Discord account (for "Discord commands follow these tick-boxes")
  if (!a.owner) {
    const dRow = el('div', '', 'discord-row small');
    const dText = a.discordVia === 'set' ? `Discord: linked (user ID ${a.discordLinked})` : a.discordVia === 'roblox' ? `Discord: linked through their Roblox account (user ID ${a.discordLinked})` : 'Discord: not linked.';
    dRow.append(el('span', `${dText} `));
    const dIn = document.createElement('input');
    dIn.className = 'acc-discord';
    dIn.inputMode = 'numeric';
    dIn.maxLength = 20;
    dIn.placeholder = 'Discord user ID';
    dIn.setAttribute('aria-label', `Discord user ID for ${a.name}`);
    dIn.value = a.discordVia === 'set' ? a.discordLinked : '';
    const dSave = el('button', a.discordVia === 'set' ? 'Change' : 'Link');
    dSave.type = 'button';
    dSave.addEventListener('click', async () => {
      try {
        const r = await api('/api/accounts', { op: 'discordid', name: a.name, discordId: dIn.value.trim() });
        toast(r.message, true);
        loadAccounts();
      } catch (err) {
        toast(err.message, false);
      }
    });
    dRow.append(dIn, dSave);
    dRow.append(el('span', ' In Discord: right-click them > Copy User ID. Leave it empty and press the button to remove it.', 'muted'));
    box.append(dRow);
  }
  if (!a.owner) {
    const voRow = el('label', '', 'switch-row small');
    const voBox = el('input');
    voBox.type = 'checkbox';
    voBox.checked = Boolean(a.viewOnly);
    voRow.append(voBox, document.createTextNode(' View only (can look at everything, change nothing)'));
    voBox.addEventListener('change', async () => {
      try {
        const r = await api('/api/accounts', { op: 'viewonly', name: a.name, on: voBox.checked });
        toast(r.message, true);
        loadAccounts();
      } catch (err) {
        voBox.checked = !voBox.checked;
        toast(err.message, false);
      }
    });
    box.append(voRow);
  }
  if (!a.owner) {
    const reqRow = el('label', '', 'switch-row small');
    const reqBox = el('input');
    reqBox.type = 'checkbox';
    reqBox.checked = Boolean(a.require2fa);
    reqRow.append(reqBox, document.createTextNode(' Require two-step login (authenticator app)'));
    reqBox.addEventListener('change', async () => {
      try {
        const r = await api('/api/accounts', { op: 'require2fa', name: a.name, on: reqBox.checked });
        toast(r.message, true);
        loadAccounts();
      } catch (err) {
        reqBox.checked = !reqBox.checked;
        toast(err.message, false);
      }
    });
    box.append(reqRow);
  }
  if (a.twoStep) {
    const tsRow = el('p', 'Two-step login: on ', 'small');
    if (!a.owner) {
      const reset = el('button', 'Turn off (lost phone)', 'warn');
      reset.type = 'button';
      reset.addEventListener('click', async () => {
        if (!confirm(`Turn off two-step login for ${a.name}? Do this if they lost their phone. They'll be logged out everywhere.`)) return;
        try {
          const r = await api('/api/2fa', { op: 'reset', name: a.name });
          toast(r.message, true);
          tsRow.textContent = 'Two-step login: off';
        } catch (err) {
          toast(err.message, false);
        }
      });
      tsRow.append(reset);
    }
    box.append(tsRow);
  }

  const grid = el('div', '', 'perm-grid');
  for (const p of PERMS) {
    const row = el('label', '', 'perm');
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.value = p.key;
    c.checked = a.perms.includes(p.key);
    checks.push(c);
    row.append(c, el('span', p.label));
    grid.append(row);
  }
  box.append(grid);
  box.append(el('p', 'Everyone can look up players. Each tick adds the buttons for that job.', 'muted small'));

  const actions = el('div', '', 'buttons spaced');
  const save = el('button', 'Save access', 'primary');
  save.type = 'button';
  save.addEventListener('click', async () => {
    save.disabled = true;
    let ok = true;
    if (dropRoblox) ok = await accountOp({ op: 'roblox', name: a.name, roblox: '' });
    let disableAt = null;
    if (on.checked && limitOn.checked) {
      disableAt = when.value ? new Date(when.value).getTime() : NaN;
      if (!Number.isFinite(disableAt)) {
        toast('Pick the date and time to switch the account off.', false);
        save.disabled = false;
        return;
      }
    }
    if (ok) ok = await accountOp({ op: 'access', name: a.name, enabled: on.checked, disableAt, perms: checks.filter((c) => c.checked).map((c) => c.value) });
    save.disabled = false;
    if (ok) close();
  });
  const cancel = el('button', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', close);
  actions.append(save, cancel);
  box.append(actions);
  return box;
}

const PRESET_NAMES = { full: 'Full access', moderator: 'Moderator', helper: 'Helper', none: 'Lookups only', custom: 'Custom' };

async function loadAccounts() {
  const { accounts, invites, inviteBase, inviteBaseIsLocal, inviteBaseFromSettings, rules } = await api('/api/accounts');
  wireRules();
  $('rulesBox').hidden = !(me && me.owner && rules);
  if (rules) {
    $('ruleDiscordTicks').checked = rules.discordFollowsTicks === true;
    $('ruleShowDiscord').checked = rules.showDiscordCommands === true;
    $('ruleShowDiscord').disabled = rules.discordFollowsTicks !== true;
  }
  accountRules = rules || {};
  const note = $('inviteBaseNote');
  note.textContent = inviteBaseIsLocal
    ? `Invite links will use ${inviteBase}, which only works on the bot's computer. Set DASHBOARD_URL in settings.txt (or DASHBOARD_ON_NETWORK=yes) so links work on other devices.`
    : `Invite links use ${inviteBase}${inviteBaseFromSettings ? ' (DASHBOARD_URL in settings.txt)' : ". To change it, set DASHBOARD_URL in settings.txt (e.g. your Tailscale Funnel link)"}.`;
  note.classList.toggle('note-warn', Boolean(inviteBaseIsLocal));
  fillList($('invites'), invites || [], (i) => {
    const li = el('li');
    li.append(el('span', `Invited: ${i.discordName} · ${i.verifiedAs ? `verified as ${i.verifiedAs}` : 'waiting for them to /verify'} · ${PRESET_NAMES[i.preset] || `${i.perms} permissions`} · by ${i.by} · link runs out ${when(i.expires)}`, 'list-text'));
    const b = el('button', 'Cancel invite', 'warn');
    b.type = 'button';
    b.addEventListener('click', () => {
      if (window.confirm(`Cancel the invite for ${i.discordName}? Their link will stop working.`)) accountOp({ op: 'cancelinvite', id: i.id });
    });
    li.append(b);
    return li;
  }, 'No invites waiting.');
  const who = $('activityWho');
  const picked = who.value;
  who.replaceChildren(el('option', 'Everyone'), ...accounts.map((a) => {
    const o = el('option', a.name);
    o.value = a.name;
    return o;
  }));
  who.options[0].value = '';
  who.value = picked;

  fillList($('accounts'), accounts, (a) => {
    const li = el('li');
    if (!a.enabled) li.classList.add('off');
    const left = el('span', '', 'list-text');
    const preset = presetName(a.perms);
    const tag = a.owner ? 'Owner' : !a.enabled ? 'Off' : { full: 'Full access', moderator: 'Moderator', helper: 'Helper', none: 'Lookups only', custom: 'Custom' }[preset];
    left.append(el('strong', a.name), el('span', tag, `tag ${a.owner ? 'owner' : !a.enabled ? 'off' : preset}`));
    left.append(document.createTextNode(` ${a.owner ? 'settings.txt login · always full access' : `${accessSummary(a)}${a.createdBy ? ` · added by ${a.createdBy}` : ''}`}${a.roblox ? ` · Roblox: ${a.roblox.name}` : ''}${a.discordId ? ` · Discord ID ${a.discordId}` : ''}`));
    if (a.require2fa && !a.twoStep && !a.owner) left.append(el('span', ' · 🔐 must set up two-step login', 'muted'));
    if (a.viewOnly) left.append(el('span', ' · 👁 view only', 'muted'));
    if (a.locked) {
      li.classList.add('locked');
      left.append(el('span', ` · 🔒 Locked after too many wrong passwords${a.lockedAt ? ` (${when(a.lockedAt)})` : ''}${me && me.owner ? '' : '. Only the owner can unlock it.'}`, 'warn-text acc-locked'));
    }
    if (a.mustChange) {
      const gone = a.tempUntil && a.tempUntil < Date.now();
      left.append(el('span', gone ? ' · ⌛ temporary password ran out (send new login details)' : ` · ⏳ hasn't chosen a password yet (temporary one works until ${new Date(a.tempUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})`, gone ? 'warn-text' : 'muted'));
    }
    const seen = a.lastSeen ? `Last seen ${when(a.lastSeen)}` : 'Not logged in';
    left.append(el('span', ` · ${seen}${a.devices ? ` on ${a.devices} device${a.devices === 1 ? '' : 's'}` : ''}`, 'seen'));
    li.append(left);
    const right = el('span', '', 'row-buttons');
    const isMe = me && a.name.toLowerCase() === me.name.toLowerCase();
    if (!a.owner && !isMe) {
      const mk = (label, cls, handler) => {
        const b = el('button', label, cls || undefined);
        b.type = 'button';
        b.addEventListener('click', handler);
        right.append(b);
        return b;
      };
      if (a.locked && me && me.owner) {
        mk('🔓 Unlock', 'primary acc-unlock', () => {
          if (window.confirm(`Unlock ${a.name}? They can log in again with their password.`)) accountOp({ op: 'unlock', name: a.name });
        });
      }
      let editor = null;
      const editBtn = mk('Edit access', 'primary', () => {
        if (editor) {
          editor.remove();
          editor = null;
          editBtn.textContent = 'Edit access';
          return;
        }
        editor = accessEditor(a, () => { if (editor) editor.remove(); editor = null; editBtn.textContent = 'Edit access'; });
        editBtn.textContent = 'Close';
        li.append(editor);
      });
      mk('Send new login details', '', () => {
        if (window.confirm(`Make a new temporary password for ${a.name}? Their old password stops working and they're logged out. You'll get a message to send them.`)) accountOp({ op: 'temppassword', name: a.name });
      });
      if (a.devices) {
        mk('Log out everywhere', '', () => {
          if (window.confirm(`Log ${a.name} out on every device?`)) accountOp({ op: 'logoutall', name: a.name });
        });
      }
      mk('Remove', 'danger', () => {
        if (window.confirm(`Remove ${a.name}'s dashboard account? They are logged out straight away.`)) accountOp({ op: 'remove', name: a.name });
      });
    } else if (isMe && !a.owner) {
      right.append(el('span', 'You', 'muted small'));
    }
    li.append(right);
    return li;
  }, 'No accounts.');
}

async function accountOp(body) {
  try {
    const r = await api('/api/accounts', body);
    toast(r.message, true);
    await loadAccounts();
    if (r.welcome) showWelcome(r.welcome);
    return true;
  } catch (err) {
    toast(err.message, false);
    return false;
  }
}

async function loadActivity() {
  const who = $('activityWho').value;
  const { rows } = await api(`/api/activity${who ? `?who=${encodeURIComponent(who)}` : ''}`);
  fillList($('activityList'), rows, (r) => {
    const li = el('li');
    if (!r.ok) li.classList.add('failed');
    li.append(el('span', `${r.who} · ${r.what}${r.details ? ` · ${r.details}` : ''}${r.ok ? '' : ' (failed)'}`, 'list-text'), el('span', when(r.at), 'when'));
    if (r.content) li.append(sentBlock(r.content));
    return li;
  }, 'Nothing yet.');
}

/** "What was sent" box: a bold first line (the title) if there is one, then the words, as plain text. */
function sentBlock(content) {
  const box = el('div', '', 'sent-box');
  box.append(el('span', 'What was sent', 'sent-label'));
  const lines = String(content).split('\n');
  const m = /^\*\*(.+)\*\*$/.exec(lines[0]);
  if (m) {
    box.append(el('strong', m[1], 'sent-title'));
    lines.shift();
  }
  if (lines.length) box.append(el('div', lines.join('\n'), 'sent-text'));
  return box;
}

// ---------------------------------------------------------------- home screen picture (v30, owner only)

const ICON_SOURCES = { uploaded: 'Using your own picture.', group: 'Using your Roblox group icon.', builtin: 'Using the plain "D" (the group icon will be used once it has downloaded).' };
async function loadIconBox() {
  $('iconBox').hidden = !(me && me.owner);
  if ($('iconBox').hidden) return;
  const r = await api('/api/appicon');
  $('iconSource').textContent = ICON_SOURCES[r.source] || '';
  $('iconReset').hidden = r.source !== 'uploaded';
  $('iconNow').src = `/apple-touch-icon.png?v=${Date.now()}`;
}

function wireIconBox() {
  $('iconFile').addEventListener('change', async () => {
    const file = $('iconFile').files[0];
    $('iconFile').value = '';
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('That picture is too big. Use one under 3 MB.');
      const res = await fetch('/api/appicon', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Dashboard': '1' }, body: file, credentials: 'same-origin' });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `Error ${res.status}`);
      toast(out.message, true);
      await loadIconBox();
    } catch (err) {
      toast(err.message, false);
    }
  });
  $('iconReset').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/appicon', { method: 'DELETE', headers: { 'X-Dashboard': '1' }, credentials: 'same-origin' });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `Error ${res.status}`);
      toast(out.message, true);
      await loadIconBox();
    } catch (err) {
      toast(err.message, false);
    }
  });
}

// ---------------------------------------------------------------- DM title (v28)

function dmPreview() {
  const meName = (me && (me.roblox || me.name)) || 'you';
  const player = currentUser || 'them';
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  const owner = Boolean(me && me.owner);
  const typed = $('aDmTitle').value.replace(/\s+/g, ' ').trim();
  const t = typed || (owner ? '' : 'Message from {me}');
  const words = { me: meName, player, date };
  $('aDmTitle').placeholder = owner ? 'No title: they just get your message' : `Message from ${meName}`;
  $('aDmPreview').textContent = t ? t.replace(/\{(me|player|date)\}/gi, (_, k) => words[k.toLowerCase()]) : 'No title, just your message';
  $('aDmNoTitle').hidden = !owner;
  $('aDmFooterNote').hidden = owner || /\{me\}/i.test(t);
}

function wireDmTitle() {
  $('aDmTitle').addEventListener('input', dmPreview);
  for (const b of document.querySelectorAll('[data-dmtitle]')) {
    b.addEventListener('click', () => {
      $('aDmTitle').value = b.dataset.dmtitle;
      dmPreview();
    });
  }
}

// ---------------------------------------------------------------- phones (v27)

const PHONE = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 760px)') : { matches: false };

/** The quick buttons at the bottom of a phone screen: only pages this account can open. */
function syncTabbar(current) {
  const bar = $('tabbar');
  if (!bar) return;
  const page = current || (document.querySelector('.page:not([hidden])') || {}).dataset?.page;
  for (const b of bar.querySelectorAll('[data-go]')) {
    const go = b.dataset.go;
    if (go === 'menu') continue;
    const navBtn = document.querySelector(`#nav [data-page="${go}"]`);
    b.hidden = !navBtn || navBtn.hidden;
    b.classList.toggle('active', go === page);
    b.setAttribute('aria-current', go === page ? 'page' : 'false');
  }
  const more = bar.querySelector('[data-go="menu"]');
  more.classList.toggle('active', Boolean(page) && ![...bar.querySelectorAll('[data-go]')].some((b) => b.dataset.go === page && !b.hidden));
  bar.hidden = false;
}

/** On phones, tables turn into cards: each cell gets its column name. */
function labelTables(root = document) {
  for (const table of root.querySelectorAll('table.table')) {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) continue;
    for (const tr of table.querySelectorAll('tbody tr')) {
      [...tr.children].forEach((td, i) => {
        if (td.tagName === 'TD' && heads[i] && td.dataset.label !== heads[i]) td.dataset.label = heads[i];
      });
    }
  }
}

/** On phones, add-on cards fold up to their title and switch; tap the title to open one. */
function foldAddons() {
  const cards = document.querySelectorAll('.page[data-page="addons"] .addon');
  for (const card of cards) {
    if (card.dataset.foldReady) continue;
    card.dataset.foldReady = '1';
    const head = card.querySelector('.addon-head h3');
    if (!head) continue;
    head.setAttribute('role', 'button');
    head.tabIndex = 0;
    const toggle = () => {
      const open = card.classList.toggle('unfolded');
      head.setAttribute('aria-expanded', String(open));
      if (open) openAddons.add(card.dataset.addon);
      else openAddons.delete(card.dataset.addon);
    };
    head.addEventListener('click', () => { if (PHONE.matches) toggle(); });
    head.addEventListener('keydown', (e) => { if (PHONE.matches && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(); } });
    if (openAddons.has(card.dataset.addon)) card.classList.add('unfolded');
    head.setAttribute('aria-expanded', String(card.classList.contains('unfolded')));
  }
  applyAddonFilter();
}
const openAddons = new Set();

function applyAddonFilter() {
  const box = $('addonFilter');
  if (!box) return;
  const want = box.querySelector('.active') ? box.querySelector('.active').dataset.show : 'all';
  const q = ($('addonSearch') ? $('addonSearch').value : '').trim().toLowerCase();
  let shown = 0;
  for (const card of document.querySelectorAll('.page[data-page="addons"] .addon')) {
    const on = card.classList.contains('on');
    const hit = !q || card.textContent.toLowerCase().includes(q);
    card.hidden = !hit || (want === 'on' && !on) || (want === 'off' && on);
    if (!card.hidden) shown += 1;
  }
  $('addonCount').textContent = `${shown} shown`;
}

function wirePhone() {
  for (const b of $('tabbar').querySelectorAll('[data-go]')) {
    b.addEventListener('click', () => {
      if (b.dataset.go === 'menu') return $('menuBtn').click();
      document.body.classList.remove('nav-open');
      $('scrim').hidden = true;
      return showPage(b.dataset.go);
    });
  }
  // Tables and add-on cards are redrawn often: label and fold them whenever the page changes.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      labelTables();
      foldAddons();
    });
  }).observe(document.body, { childList: true, subtree: true });
  for (const b of $('addonFilter').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      for (const o of $('addonFilter').querySelectorAll('button')) o.classList.toggle('active', o === b);
      applyAddonFilter();
    });
  }
  $('addonSearch').addEventListener('input', applyAddonFilter);
  $('addonsFoldAll').addEventListener('click', () => {
    const cards = [...document.querySelectorAll('.page[data-page="addons"] .addon:not([hidden])')];
    const open = !cards.every((c) => c.classList.contains('unfolded'));
    for (const c of cards) {
      c.classList.toggle('unfolded', open);
      if (open) openAddons.add(c.dataset.addon);
      else openAddons.delete(c.dataset.addon);
    }
    $('addonsFoldAll').textContent = open ? 'Fold all' : 'Open all';
  });
}

// ---------------------------------------------------------------- owner tools (v32)

function ownerButton(text, fn) {
  const b = el('button', text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

async function loadOwnerTools() {
  if (!(me && me.owner)) return;
  const o = await api('/api/owner');
  const p = o.panic || {};
  $('panicCard').classList.toggle('pressed', Boolean(p.on));
  $('panicState').textContent = p.on ? `🚨 ON since ${when(p.at)} (by ${p.by}${p.reason ? `: ${p.reason}` : ''}).` : p.at ? `Off (last changed ${when(p.at)} by ${p.by}).` : 'Off.';
  $('panicOn').hidden = Boolean(p.on);
  $('panicOff').hidden = !p.on;
  fillList($('onlineList'), o.online.slice(0, 15), (a) => {
    const fresh = Date.now() - a.lastSeen < 3 * 60_000;
    return el('li', `${fresh ? '🟢' : '⚪'} ${a.name} · ${fresh ? 'online now' : `last seen ${when(a.lastSeen)}`}${a.devices > 1 ? ` · ${a.devices} devices` : ''}`);
  }, 'Nobody is logged in.');
  $('healthUrl').textContent = o.healthUrl;
  $('healthNote').textContent = o.hasBase ? 'It answers "ok" while Discord and Roblox are both working, and an error if not. Keep it private.' : 'Set DASHBOARD_URL in settings.txt (your .ts.net address) to get the full address, and keep Tailscale Funnel on.';
  fillList($('backupList'), o.backups.slice(0, 10), (name) => {
    const li = el('li', '');
    li.append(el('span', name, 'list-text'), ownerButton('Check', async () => {
      try {
        const r = await api('/api/owner', { op: 'checkbackup', name });
        toast(r.message, r.good);
      } catch (err) {
        toast(err.message, false);
      }
    }), ownerButton('Restore', async () => {
      if (!window.confirm(`Put everything back to the backup from ${name}? Anything changed since then is undone (a safety copy of today's data is kept). The bot restarts.`)) return;
      try {
        const r = await api('/api/owner', { op: 'restore', name });
        toast(r.message, true);
      } catch (err) {
        toast(err.message, false);
      }
    }));
    return li;
  }, 'No backups yet. They are made once a day.');
  $('statusLine').replaceChildren();
  if (o.statusUrl) $('statusLine').append('🌐 Public status page: ', Object.assign(el('a', o.statusUrl), { href: o.statusUrl, target: '_blank', rel: 'noopener' }));
}

function wireOwnerTools() {
  $('panicOn').addEventListener('click', async () => {
    const reason = window.prompt('Press the panic button? Everyone else is logged out and ranking stops.\n\nReason (optional):', '');
    if (reason === null) return;
    try {
      toast((await api('/api/owner', { op: 'panic', on: true, reason })).message, true);
    } catch (err) {
      toast(err.message, false);
    }
    loadOwnerTools().catch(() => {});
  });
  $('panicOff').addEventListener('click', async () => {
    if (!window.confirm('Turn the panic button off? Staff can log in and ranking works again.')) return;
    try {
      toast((await api('/api/owner', { op: 'panic', on: false })).message, true);
    } catch (err) {
      toast(err.message, false);
    }
    loadOwnerTools().catch(() => {});
  });
  $('healthCopy').addEventListener('click', () => {
    navigator.clipboard.writeText($('healthUrl').textContent).then(() => toast('Copied.', true), () => toast('Press and hold the address to copy it.', false));
  });
  $('healthNew').addEventListener('click', async () => {
    if (!window.confirm('Make a new address? The old one stops working.')) return;
    try {
      toast((await api('/api/owner', { op: 'newhealth' })).message, true);
    } catch (err) {
      toast(err.message, false);
    }
    loadOwnerTools().catch(() => {});
  });
}

// ---------------------------------------------------------------- admin log (owner only)

const AL_ICONS = { security: '🔐', accounts: '👥', settings: '⚙️', actions: '⚡' };
let alOldest = null;

function adminLogQuery(extra = {}) {
  const q = new URLSearchParams();
  const put = (k, v) => { if (v) q.set(k, v); };
  put('who', $('alWho').value);
  put('kind', $('alKind').value);
  put('what', $('alWhat').value);
  put('from', $('alFrom').value);
  put('to', $('alTo').value);
  put('tfrom', $('alTFrom').value);
  put('tto', $('alTTo').value);
  put('q', $('alQ').value.trim());
  if ($('alFailed').checked) q.set('failed', '1');
  for (const [k, v] of Object.entries(extra)) put(k, String(v));
  return q.toString();
}

function adminLogRow(r, kinds) {
  const li = el('li', '', 'al-row');
  if (!r.ok) li.classList.add('failed');
  const head = el('div', '', 'al-head');
  const who = el('button', r.who || '?', 'link');
  who.type = 'button';
  who.addEventListener('click', () => { $('alWho').value = r.who; loadAdminLog(); });
  head.append(el('span', AL_ICONS[r.kind] || '•', 'al-ico'), ...(window.PERSONAL ? [window.PERSONAL.avatar(r.who, 'tiny')] : []), who, el('strong', ` ${r.what}`), r.ok ? '' : el('span', 'failed', 'pill'), el('span', when(r.at), 'when'));
  li.append(head);
  const bits = [r.details, r.server ? `Server: ${r.server}` : ''].filter(Boolean).join(' · ');
  if (bits) li.append(el('div', bits, 'al-details small'));
  if (r.content) li.append(sentBlock(r.content));
  li.title = kinds[r.kind] || '';
  return li;
}

let alAsk = 0;
async function loadAdminLog(more = false) {
  const mine = ++alAsk;
  const data = await api(`/api/adminlog?${adminLogQuery(more && alOldest ? { before: alOldest } : {})}`);
  if (mine !== alAsk) return; // a newer search has started
  // filters
  const kind = $('alKind');
  if (kind.options.length === 1) for (const [k, v] of Object.entries(data.kinds)) kind.append(Object.assign(el('option', v), { value: k }));
  const who = $('alWho');
  const picked = who.value;
  who.replaceChildren(Object.assign(el('option', 'Everyone'), { value: '' }), ...data.accounts.map((a) => Object.assign(el('option', `${a.name}${a.removed ? ' (removed)' : ''}`), { value: a.name })));
  who.value = picked;
  const whatBox = $('alWhat');
  const pickedWhat = whatBox.value;
  const kindNow = $('alKind').value;
  const groups = {};
  for (const x of data.actions) if (!kindNow || x.kind === kindNow) (groups[x.kind] = groups[x.kind] || []).push(x);
  whatBox.replaceChildren(Object.assign(el('option', 'Anything'), { value: '' }), ...Object.entries(groups).map(([k, list]) => {
    const g = document.createElement('optgroup');
    g.label = data.kinds[k] || k;
    g.append(...list.map((x) => Object.assign(el('option', `${x.what} (${x.count})`), { value: x.what })));
    return g;
  }));
  whatBox.value = [...whatBox.options].some((o) => o.value === pickedWhat) ? pickedWhat : '';
  // summary table
  const body = $('alAccounts').querySelector('tbody');
  body.replaceChildren(...data.accounts.map((a) => {
    const tr = document.createElement('tr');
    const td = (...x) => { const c = document.createElement('td'); c.append(...x); return c; };
    const name = el('button', a.name, 'link');
    name.type = 'button';
    name.addEventListener('click', () => { $('alWho').value = a.name; loadAdminLog(); $('alList').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    const nameCell = td(name);
    if (a.owner) nameCell.append(el('span', 'owner', 'pill'));
    if (a.removed) nameCell.append(el('span', 'removed', 'pill'));
    else if (!a.enabled) nameCell.append(el('span', 'switched off', 'pill'));
    const failed = td(String(a.failed));
    if (a.failed) failed.classList.add('bad');
    tr.append(nameCell, td(a.lastSeen ? when(a.lastSeen) : 'never'), td(String(a.week)), failed, td(String(a.total)));
    return tr;
  }));
  // the log
  const rows = data.rows;
  if (more) for (const r of rows) $('alList').append(adminLogRow(r, data.kinds));
  else fillList($('alList'), rows, (r) => adminLogRow(r, data.kinds), 'Nothing matches those filters.');
  if (rows.length) alOldest = rows[rows.length - 1].at;
  const shown = $('alList').querySelectorAll('.al-row').length;
  $('alCount').textContent = more ? `Showing ${shown}` : `${data.total} matching ${data.total === 1 ? 'entry' : 'entries'}${data.total > rows.length ? ` (showing the newest ${rows.length})` : ''}`;
  $('alMore').hidden = !data.more;
  $('alKeep').textContent = `Kept for ${data.keepDays} days. Includes logins, wrong passwords, every action, account changes and settings changes.`;
}

function wireAdminLog() {
  $('alForm').addEventListener('submit', (e) => { e.preventDefault(); loadAdminLog().catch((err) => toast(err.message, false)); });
  for (const id of ['alWho', 'alKind', 'alWhat', 'alFrom', 'alTo', 'alTFrom', 'alTTo', 'alFailed']) $(id).addEventListener('change', () => loadAdminLog().catch((err) => toast(err.message, false)));
  $('alMore').addEventListener('click', () => loadAdminLog(true).catch((err) => toast(err.message, false)));
  $('alReset').addEventListener('click', () => {
    for (const id of ['alWho', 'alKind', 'alWhat', 'alFrom', 'alTo', 'alTFrom', 'alTTo', 'alQ']) $(id).value = '';
    $('alFailed').checked = false;
    loadAdminLog().catch((err) => toast(err.message, false));
  });
  $('alCsv').addEventListener('click', async () => {
    try {
      const res = await fetch(`/api/adminlog.csv?${adminLogQuery()}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
      const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'admin-log.csv';
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast(`Downloaded ${name}.`, true);
    } catch (err) {
      toast(err.message, false);
    }
  });
}

// ---------------------------------------------------------------- account setup (Discord invite link)

let setupToken = null;

async function showSetup(token) {
  setupToken = token;
  $('login').hidden = true;
  $('app').hidden = true;
  $('setup').hidden = false;
  $('setupError').textContent = '';
  $('setupFields').hidden = true;
  $('setupIntro').textContent = 'Checking your link…';
  try {
    const r = await api('/api/setup/check', { token });
    $('setupGroup').textContent = `${r.group} staff dashboard`;
    $('setupVerify').hidden = r.verified;
    $('setupVerified').hidden = !r.verified;
    $('setupVerified').textContent = r.verified ? `✓ Verified as Roblox user ${r.robloxName}` : '';
    if (!r.verified) {
      $('setupIntro').textContent = `Hi ${r.discordName}! ${r.invitedBy} invited you to the staff dashboard. Before you can make your account, your Discord account needs to be linked to your Roblox account. This link runs out ${when(r.expires)}.`;
      return;
    }
    $('setupIntro').textContent = `Hi ${r.discordName}! ${r.invitedBy} invited you. Pick the username and password you'll use to log in. This link runs out ${when(r.expires)}.`;
    if (!$('setupName').value) $('setupName').value = r.suggested || '';
    $('setupFields').hidden = false;
    ($('setupName').value ? $('setupPass') : $('setupName')).focus();
  } catch (err) {
    $('setupIntro').textContent = '';
    $('setupError').textContent = err.message;
  }
}

// ---------------------------------------------------------------- overview

let chartDays = null;
function drawChart(days) {
  chartDays = days;
  const box = $('chart');
  box.replaceChildren();
  const NS = 'http://www.w3.org/2000/svg';
  // Drawn at the box's real width so the labels stay readable on phones.
  const W = Math.max(280, Math.round(box.clientWidth || 700));
  const H = W < 500 ? 160 : 190;
  const labelEvery = W < 420 ? 4 : W < 640 ? 3 : 2;
  const pad = { l: 28, r: 8, t: 12, b: 26 };
  const max = Math.max(1, ...days.map((d) => d.count));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart-svg');
  const bw = (W - pad.l - pad.r) / days.length;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  for (const v of [0, Math.ceil(max / 2), max]) {
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', pad.l);
    line.setAttribute('x2', W - pad.r);
    line.setAttribute('y1', y(v));
    line.setAttribute('y2', y(v));
    line.setAttribute('class', 'grid-line');
    svg.append(line);
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', pad.l - 6);
    t.setAttribute('y', y(v) + 4);
    t.setAttribute('class', 'axis axis-y');
    t.textContent = String(v);
    svg.append(t);
  }
  days.forEach((d, i) => {
    const x = pad.l + i * bw + bw * 0.18;
    const h = (H - pad.t - pad.b) * (d.count / max);
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', x);
    r.setAttribute('y', H - pad.b - h);
    r.setAttribute('width', bw * 0.64);
    r.setAttribute('height', Math.max(h, d.count ? 2 : 0));
    r.setAttribute('rx', 3);
    r.setAttribute('class', i === days.length - 1 ? 'bar today' : 'bar');
    const title = document.createElementNS(NS, 'title');
    title.textContent = `${new Date(d.day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.count} action${d.count === 1 ? '' : 's'}`;
    r.append(title);
    svg.append(r);
    const fromEnd = days.length - 1 - i;
    if (fromEnd % labelEvery === 0) {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', x + bw * 0.32);
      t.setAttribute('y', H - 8);
      t.setAttribute('class', 'axis axis-x');
      t.textContent = i === days.length - 1 ? 'Today' : new Date(d.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      svg.append(t);
    }
  });
  box.append(svg);
}

function duration(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

async function loadStats() {
  const s = await api('/api/stats');
  $('statVisits').textContent = num(s.game && s.game.visits);
  $('statLikes').textContent = typeof s.likes === 'number' ? `${s.likes}%` : '–';
  $('statJoin').textContent = s.joinRequests ? `${num(s.joinRequests.count)}${s.joinRequests.more ? '+' : ''}` : '–';
  $('statToday').textContent = num(s.actionsToday);
  $('statStrikes').textContent = num(s.strikes7);
  $('statLinked').textContent = num(s.linked);
  $('statQuiz').textContent = typeof s.quizWaiting === 'number' ? num(s.quizWaiting) : '–';
  $('statWatch').textContent = num(s.watchlist);
  $('chartNote').textContent = `${num(s.actions7)} actions in the last 7 days · ${num(s.warnings7)} Discord warnings this week`;
  drawChart(s.days);
  const h = s.health;
  // v50: a red banner on every page while a second copy of the bot is running
  const banner = $('copiesBanner');
  if (banner) {
    banner.hidden = !h.otherCopies;
    banner.textContent = h.otherCopies ? `⚠️ Two copies of the bot are running from the same folder (the other one: ${h.otherCopies}). Commands may be answered twice. Stop one of them: see START-HERE Step 36.` : '';
  }
  const items = [
    [h.discord, h.discord ? `Discord: connected${typeof h.discordPing === 'number' ? ` (${h.discordPing} ms)` : ''}` : 'Discord: not connected'],
    [Boolean(overviewData && overviewData.bot), overviewData && overviewData.bot ? `Roblox: logged in as @${overviewData.bot.name}` : 'Roblox: not reachable'],
    [h.gameCommands, h.gameCommands ? 'Game features: on (API key set)' : 'Game features: off (no ROBLOX_API_KEY)'],
    [h.groupRoute === 'key', h.groupRoute === 'key' ? 'Rank changes and join requests: API key (doesn\'t expire)' : h.groupRoute === 'nokeyaccess' ? 'Rank changes and join requests: cookie (give the API key group access, START-HERE Step 35)' : 'Rank changes and join requests: cookie'],
    [!h.otherCopies, h.otherCopies ? `⚠️ Another copy of the bot is running from this folder: ${h.otherCopies}. Stop one of them (START-HERE Step 36).` : 'Copies running: just this one'],
    ...(h.icloud ? [[false, `⚠️ ${h.icloud} Move the bot folder to your home folder (START-HERE Step 36).`]] : []),
    [h.settingsPrivate !== 'shared', h.settingsPrivate === 'shared' ? 'settings.txt: other accounts on this computer can read it (START-HERE Step 35)' : h.settingsPrivate === 'private' ? 'settings.txt: only the bot can read it' : 'settings.txt: check its permissions (START-HERE Step 35)'],
    [h.logChannel, h.logChannel ? 'Log channel: set' : 'Log channel: not set (LOG_CHANNEL_ID)'],
    [h.announcementChannel, h.announcementChannel ? 'Announcements channel: set' : 'Announcements channel: not set'],
    [true, `Running for ${duration(h.uptimeSeconds)}`],
  ];
  fillList($('health'), items, ([ok, text]) => el('li', text, ok ? 'good' : 'bad'), '');
}

/** My account: the Roblox account they proved they own, or the way to link one. */
function drawMyRoblox() {
  if (!me) return;
  const linked = Boolean(me.roblox);
  $('myRobloxLine').textContent = linked
    ? `✅ Linked to ${me.roblox} (proven). Your announcements say "Posted by ${me.roblox}".`
    : `Not linked yet${me.robloxUnverified ? ` (${me.robloxUnverified} was never proven, so it isn't used)` : ''}. Prove which Roblox account is yours, so your name shows on what you do.`;
  const proving = !$('myRobloxProof').hidden;
  $('myRobloxForm').hidden = linked || proving;
  $('myRobloxClear').hidden = !linked;
  $('myRobloxDiscord').hidden = !me.discordRoblox;
  if (me.discordRoblox) $('myRobloxDiscord').textContent = `Use my Discord /verify (${me.discordRoblox})`;
}

async function loadOverview() {
  const o = await api('/api/overview');
  overviewData = o;
  $('login').hidden = true;
  $('setup').hidden = true;
  $('app').hidden = false;

  me = o.me;
  if ($('aDmTitle') && document.activeElement !== $('aDmTitle')) {
    $('aDmTitle').value = (me && me.dmTitle) || '';
    dmPreview();
  }
  PERMS = o.permissions || [];
  PRESETS = o.presets || {};
  ACTION_PERM = o.actionPermission || {};
  applyPermissions();
  if (window.WELCOME) window.WELCOME.start(Boolean(o.need2fa)); // v48: short menu and "Make it yours"
  loadServerPicker().catch(() => {}); // doesn't hold up the rest of the page
  const summary = me ? (me.owner ? 'Owner · full access' : accessSummary({ ...me, enabled: true })) : '';
  $('meLine').textContent = me ? `Logged in as ${me.name} · ${summary}` : '';
  $('accountLine').textContent = me ? `${me.name} · ${summary}` : '';
  drawMyRoblox();
  $('myPassForm').hidden = Boolean(me && me.owner);
  $('ownerNote').hidden = !(me && me.owner);
  if (can('accounts')) loadAccounts().catch((err) => toast(err.message, false));

  $('groupName').textContent = o.group ? o.group.name : 'Staff dashboard';
  $('botLine').textContent = o.bot ? `Bot account @${o.bot.name} · ${o.bot.roleName} (rank ${o.bot.rank})${o.gameCommands ? '' : ' · game features off (no API key)'}` : 'Could not reach Roblox';
  $('statMembers').textContent = num(o.group && o.group.memberCount);
  $('statPlaying').textContent = num(o.game && o.game.playing);
  $('statMods').textContent = num(o.moderators.length);
  $('statTemp').textContent = num(o.tempBans);

  for (const id of ['aRank', 'listRank', 'bulkRank']) {
    const rank = $(id);
    const picked = rank.value;
    rank.replaceChildren(...o.roles.map((r) => {
      const opt = el('option', `${r.name} (rank ${r.rank})`);
      opt.value = String(r.id);
      return opt;
    }));
    if (picked) rank.value = picked;
  }
  fillGamePickers(o.gameUniverseIds, gamesInfo ? gamesInfo.games : null);
  fillShutdownOptions(o);
  fillHostOptions(o);
  fillTemplates(o.templates || []);
  fillBooked($('comingUp'), (o.booked || []).slice(0, 3), 'Nothing booked. Book shifts and training in Shifts & training.', false);
  fillRunning($('runningOverview'), o.running || [], 'No shift or training is running right now.');

  fillList($('mods'), o.moderators, (m) => {
    const li = el('li');
    li.append(playerLink(m.name, m.name));
    if (can('moderators')) {
      const btn = el('button', 'Remove');
      btn.type = 'button';
      btn.addEventListener('click', () => doAction('removemod', { user: m.name }, `Remove @${m.name} as moderator from all your games?`));
      li.append(btn);
    }
    return li;
  }, 'Nobody yet. Add a Roblox username above, or look up a player and click Make moderator.');
  $('modGames').textContent = o.gameUniverseIds.length ? `Games that get this list: ${o.gameUniverseIds.join(', ')}` : 'No games set up (ROBLOX_UNIVERSE_ID in settings.txt).';

  fillList($('recent'), o.recent, (r) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    if (r.name) text.append(playerLink(r.name, r.userId), document.createTextNode(': '));
    text.append(document.createTextNode(`${r.action}${r.details ? ` · ${r.details}` : ''}${r.reason && r.reason !== 'No reason given' ? ` · ${r.reason}` : ''} — by ${r.by}`));
    li.append(text, el('span', when(r.at), 'when'));
    return li;
  }, 'Nothing yet.');

  if (window.FEATURES) window.FEATURES.afterOverview(o);
  // Two-step login required (Dashboard security add-on) but not on yet: only My account works.
  if (o.need2fa) {
    $('need2faNote').hidden = false;
    if (currentPage !== 'account') showPage('account', { push: false });
    return;
  }
  $('need2faNote').hidden = true;

  // Show the page from the address bar (e.g. #players) once we know what this account may see.
  const wanted = (location.hash || '#overview').slice(1);
  const visible = document.querySelector('.page:not([hidden])');
  if (!visible || visible.dataset.page !== wanted) showPage(wanted, { push: false });

  loadStats().catch(() => {});
}

// ---------------------------------------------------------------- players

/** A clickable @name that opens the player in the Players section. */
function playerLink(name, idOrName) {
  const link = el('button', `@${name}`, 'link');
  link.type = 'button';
  link.addEventListener('click', () => openPlayer(String(idOrName ?? name)));
  if (!window.FEATURES) return link;
  // the name, plus a ⋯ button with quick options (features.js)
  const wrap = el('span', '', 'player-chip');
  wrap.append(link, window.FEATURES.menuButton(name, idOrName));
  return wrap;
}

async function openPlayer(query) {
  showPage('players');
  $('lookupInput').value = query;
  try {
    await lookup(query);
  } catch (err) {
    toast(err.message, false);
  }
}

function rememberPlayer(name, id) {
  const list = store.get('recentPlayers', []).filter((p) => String(p.id) !== String(id));
  list.unshift({ name, id });
  store.set('recentPlayers', list.slice(0, 8));
  drawRecentPlayers();
}

function drawRecentPlayers() {
  const list = store.get('recentPlayers', []);
  $('recentPlayersWrap').hidden = !list.length;
  $('recentPlayers').replaceChildren(...list.map((p) => {
    const b = el('button', `@${p.name}`, 'chip');
    b.type = 'button';
    b.addEventListener('click', () => openPlayer(String(p.id)));
    return b;
  }));
}

async function lookup(query) {
  const p = await api(`/api/lookup?q=${encodeURIComponent(query)}`);
  currentUser = p.user.name;
  dmPreview();
  currentUserId = p.user.id;
  rememberPlayer(p.user.name, p.user.id);
  $('player').hidden = false;
  $('pAvatar').src = p.headshot || '';
  $('pAvatar').hidden = !p.headshot;
  setImage($('pAvatarFull'), p.avatar);
  $('pName').textContent = `${p.user.displayName} (@${p.user.name})`;
  $('pName').href = `https://www.roblox.com/users/${encodeURIComponent(p.user.id)}/profile`;
  $('pMeta').textContent = `User ID ${p.user.id}`;
  $('pBannedNote').hidden = !p.robloxBanned;
  $('pDescription').textContent = p.description || '';
  $('pDescription').hidden = !p.description;
  $('pRank').textContent = p.role ? `${p.role.name} (rank ${p.role.rank})${p.role.rank >= p.botRank ? ' · above the bot, cannot be changed' : ''}` : 'Not in the group';
  $('pAge').textContent = p.created ? `${num(p.ageDays)} days (joined Roblox ${day(p.created)})${p.ageDays < 30 ? ' · new account' : ''}` : 'Unknown';
  $('pPastNames').textContent = p.pastNames && p.pastNames.length ? p.pastNames.join(', ') : 'None';
  $('pGroupBan').textContent = p.groupBan;
  $('pGameBan').textContent = p.gameBan;
  $('pStrikes').textContent = p.strikes && p.strikeList && p.strikeList[0] ? `${p.strikes} (latest: ${p.strikeList[0].reason || 'no reason'})` : String(p.strikes);
  $('pPoints').textContent = typeof p.points === 'number' ? num(p.points) : String(p.points);
  $('pMod').textContent = p.moderator ? 'Yes' : 'No';
  $('pDiscord').textContent = p.discordId ? `Linked (Discord ID ${p.discordId})` : 'Not linked';
  $('pQuiz').textContent = quizLine(p.quiz);
  $('pInGame').textContent = p.inGame
    ? `Yes: ${p.inGame.game}${p.inGame.private ? ' (private server)' : ''}${p.inGame.joined ? `, for ${since(p.inGame.joined)}` : ''} · ${p.inGame.players} in that server`
    : 'No';
  fillList($('pNotes'), p.notes || [], (n) => {
    const li = el('li');
    li.append(el('span', `${n.text} — by ${n.by}`, 'list-text'));
    const right = el('span', '', 'row-buttons');
    right.append(el('span', when(n.at), 'when'));
    if (can('strikes')) {
      const x = el('button', 'Remove');
      x.type = 'button';
      x.addEventListener('click', () => doAction('removenote', { user: String(p.user.id), at: n.at, reason: '' }, `Remove this note? "${n.text.slice(0, 80)}${n.text.length > 80 ? '…' : ''}"`, x));
      right.append(x);
    }
    li.append(right);
    return li;
  }, 'No staff notes. Type one in the box above and click Save note.');
  $('pWatchNote').hidden = !p.watch;
  $('pWatchNote').textContent = p.watch ? `On the watchlist: ${p.watch.reason}${p.watch.by ? ` (added by ${p.watch.by}${p.watch.at ? `, ${day(p.watch.at)}` : ''})` : ''}` : '';
  const blacklisted = Boolean(p.quiz && p.quiz.blacklisted);
  playerToggles = {
    quizblacklist: !blacklisted,
    quizunblacklist: blacklisted,
    quizretake: Boolean(p.quiz && p.quiz.cooldownUntil),
    unwatch: Boolean(p.watch),
    watching: Boolean(p.watch),
  };
  applyPlayerToggles();
  fillList($('pStrikeList'), p.strikeList || [], (s) => {
    const li = el('li');
    li.append(el('span', `${s.reason || 'No reason'} — by ${s.by || 'unknown'}`, 'list-text'), el('span', when(s.at), 'when'));
    return li;
  }, 'No strikes.');
  fillList($('pHistory'), p.history, (h) => {
    const li = el('li');
    li.append(el('span', `${h.action}${h.details ? ` · ${h.details}` : ''}${h.reason && h.reason !== 'No reason given' ? ` · ${h.reason}` : ''} — by ${h.moderatorTag || 'unknown'}`, 'list-text'), el('span', when(h.at), 'when'));
    return li;
  }, 'Nothing recorded yet.');
  // v50: full timeline, loaded when it's opened
  const tlBox = $('pTimelineBox');
  if (tlBox) {
    tlBox.open = false;
    $('pTimeline').replaceChildren();
    tlBox.ontoggle = async () => {
      if (!tlBox.open || $('pTimeline').childNodes.length) return;
      try {
        const r = await api(`/api/playertimeline?id=${encodeURIComponent(p.user.id)}&name=${encodeURIComponent(p.user.name)}`);
        const ICON = { action: '⚙️', note: '📝', strike: '⚠️', log: '📜', session: '🎤' };
        fillList($('pTimeline'), r.items, (x) => {
          const li = el('li');
          li.append(el('span', `${ICON[x.kind] || '•'} ${x.text}${x.by ? ` — by ${x.by}` : ''}${x.server ? ` (${x.server})` : ''}`, 'list-text'), el('span', when(x.at), 'when'));
          return li;
        }, 'Nothing recorded yet.');
      } catch (err) {
        toast(err.message, false);
      }
    };
  }
  if (window.PERSONAL) window.PERSONAL.playerExtra(p.user).catch(() => {}); // cases, appeals, bugs, tickets, orders (v36)
  if (window.BIG) window.BIG.player(p.user).catch(() => {}); // evidence, ban templates (v42)
}

async function copy(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label} copied.`, true);
  } catch {
    window.prompt(`Copy the ${label.toLowerCase()}:`, text);
  }
}

// ---------------------------------------------------------------- lists (shared)

const LIST_BUTTONS = {
  acceptjoin: ['Accept', ''],
  declinejoin: ['Decline', 'warn'],
  groupunban: ['Unban', ''],
  gameunban: ['Unban', ''],
  clearstrikes: ['Clear', ''],
  unlink: ['Unlink', 'warn'],
};
const LIST_NOTES = {
  joinrequests: 'People waiting to join the group (empty if anyone can join without approval).',
  groupbans: 'The 25 most recent group bans.',
  gamebans: 'Players banned from your game.',
  rank: 'Up to 100 members holding this rank, newest first.',
  auditlog: "Roblox's own record of the last 25 group actions, by anyone.",
  modstats: 'Actions each moderator has done through the bot and dashboard in the last 30 days.',
  tempbans: 'Group bans that lift by themselves, soonest first.',
  strikes: 'Players with the most strikes.',
  warnings: 'The latest Discord warnings given with /warn.',
  links: 'Roblox accounts linked to Discord with /verify.',
};

/** Loads a list from the server into a <ul>. Returns the data. */
async function showList(type, ul, { query = '', refresh, filter, noteEl } = {}) {
  const data = await api(`/api/list?type=${encodeURIComponent(type)}${query}`);
  let rows = data.rows;
  if (filter) rows = rows.filter(filter);
  if (noteEl) noteEl.textContent = `${data.note || LIST_NOTES[type] || ''}${data.more ? ' There are more than shown.' : ''}`;
  fillList(ul, rows, (r) => {
    const li = el('li');
    const left = el('span', '', 'list-text');
    if (r.id !== null && r.id !== undefined && type !== 'modstats') left.append(playerLink(r.name, r.id));
    else left.append(el('strong', r.name));
    left.append(document.createTextNode(` · ${r.text}`));
    li.append(left);
    const right = el('span', '', 'row-buttons');
    if (r.at) right.append(el('span', when(r.at), 'when'));
    for (const action of (r.buttons || []).filter((x) => can(ACTION_PERM[x]))) {
      const [label, cls] = LIST_BUTTONS[action] || [action, ''];
      const b = el('button', label, cls || undefined);
      b.type = 'button';
      b.addEventListener('click', () => doAction(action, { user: String(r.id ?? r.name), reason: '' }, `${label} @${r.name}?`, b, refresh));
      right.append(b);
    }
    li.append(right);
    return li;
  }, 'Nothing here.');
  return data;
}

async function loadList() {
  const type = $('listType').value;
  const query = type === 'rank' ? `&roleId=${encodeURIComponent($('listRank').value)}` : '';
  const button = $('listLoad');
  button.disabled = true;
  try {
    await showList(type, $('listRows'), { query, refresh: loadList, noteEl: $('listNote') });
  } catch (err) {
    $('listNote').textContent = '';
    $('listRows').replaceChildren();
    toast(err.message, false);
  } finally {
    button.disabled = false;
  }
}

// ---------------------------------------------------------------- group

async function loadGroup() {
  const g = await api('/api/group');
  const facts = [
    ['Name', g.name],
    ['Members', num(g.memberCount)],
    ['Owner', g.owner ? `@${g.owner.name}` : 'Nobody'],
    ['Joining', g.publicEntry ? 'Anyone can join' : 'Join requests need approval'],
    ['Group shout', g.shout && g.shout.body ? `"${g.shout.body}"${g.shout.by ? ` — @${g.shout.by}` : ''}${g.shout.at ? `, ${when(g.shout.at)}` : ''}` : 'None'],
  ];
  $('gInfo').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
  const link = el('a', 'Open the group on Roblox');
  link.href = g.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  $('gInfo').append(el('dt', 'Page'), Object.assign(el('dd'), {}));
  $('gInfo').lastChild.append(link);
  $('gDescription').textContent = g.description;
  $('gDescription').hidden = !g.description;
  const tbody = $('gRoles');
  tbody.replaceChildren(...g.roles.map((r) => {
    const tr = el('tr');
    tr.append(el('td', String(r.rank)), el('td', `${r.name}${r.protected ? ' (protected)' : ''}`), el('td', num(r.members)));
    const td = el('td');
    if (can('lists') && r.rank > 0) {
      const b = el('button', 'Members', 'small-btn');
      b.type = 'button';
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await showList('rank', $('gRoleMembers'), { query: `&roleId=${encodeURIComponent(r.id)}` });
        } catch (err) {
          toast(err.message, false);
        } finally {
          b.disabled = false;
        }
      });
      td.append(b);
    }
    tr.append(td);
    return tr;
  }));
}

// ---------------------------------------------------------------- games

let gamesInfo = null;

function fillGamePickers(ids, games) {
  const names = {};
  for (const g of games || []) names[g.universeId] = g.name;
  for (const sel of document.querySelectorAll('.game-picker')) {
    const picked = sel.value;
    const opts = [];
    const mainOpt = el('option', 'Main game (every server)');
    mainOpt.value = 'main';
    opts.push(mainOpt);
    if ((ids || []).length > 1) {
      const all = el('option', 'Every game');
      all.value = 'all';
      opts.push(all);
      for (const id of ids) {
        const o = el('option', names[id] ? `${names[id]} only` : `Game ${id} only`);
        o.value = String(id);
        opts.push(o);
      }
    }
    sel.replaceChildren(...opts);
    if (picked && [...sel.options].some((o) => o.value === picked)) sel.value = picked;
  }
}

async function loadGames() {
  gamesInfo = await api('/api/games');
  fillGamePickers(overviewData ? overviewData.gameUniverseIds : [], gamesInfo.games);
  $('gamesList').replaceChildren(...gamesInfo.games.map((g) => {
    const card = el('section', '', 'card game-card');
    if (g.thumbnail) {
      const img = el('img', undefined, 'game-thumb');
      img.alt = '';
      setImage(img, g.thumbnail);
      card.append(img);
    }
    const body = el('div', '', 'game-body');
    const title = el('h3', g.name);
    if (g.main) title.append(el('span', 'Main game', 'tag full'));
    body.append(title);
    const dl = el('dl', '', 'facts compact');
    const rows = [
      ['Playing now', num(g.playing)],
      ['Visits', num(g.visits)],
      ['Favourites', num(g.favorites)],
      ['Likes', g.likes ? `${g.likes.percent}% (${num(g.likes.up)} up, ${num(g.likes.down)} down)` : '–'],
      ['Server size', g.maxPlayers ? `${g.maxPlayers} players` : '–'],
      ['Last updated', g.updated ? when(g.updated) : '–'],
      ['Universe ID', g.universeId],
    ];
    for (const [k, v] of rows) dl.append(el('dt', k), el('dd', v));
    body.append(dl);
    if (g.url) {
      const a = el('a', 'Open on Roblox');
      a.href = g.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      body.append(a);
    }
    card.append(body);
    return card;
  }));
}

// ---------------------------------------------------------------- hosting shifts and training

let hostInfo = null;

function fillHostOptions(o) {
  if (!o.sessionTypes) return;
  hostInfo = o;
  if (!$('hostType').options.length) {
    $('hostType').replaceChildren(...o.sessionTypes.map((t) => Object.assign(el('option', t.label), { value: t.key })));
    $('hostStarts').replaceChildren(...o.startsIn.map((m) => Object.assign(el('option', m ? `In ${m} minutes` : 'Now'), { value: String(m) })));
  }
  const h = o.hosting || {};
  const ping = $('hostType').value === 'training' ? h.trainingPing : h.shiftPing;
  const where = [
    h.game ? 'the main game' : null,
    h.channel ? `your Discord announcements channel${ping ? ' (with a role ping)' : ''}` : null,
  ].filter(Boolean);
  $('hostWhere').textContent = where.length
    ? `Goes to: ${where.join(' and ')}.${h.channel ? '' : ' Set ANNOUNCEMENT_CHANNEL_ID in settings.txt to post in Discord too.'}`
    : 'Set ANNOUNCEMENT_CHANNEL_ID (and ROBLOX_API_KEY for the game) in settings.txt first.';
  showHostPreview();
  fillSessionPickers(o);
}

function hostNameShown() {
  return $('hostName').value.trim() || (me && me.roblox) || (me && me.name) || 'You';
}

function showHostPreview() {
  if (!hostInfo) return;
  const type = $('hostType').value;
  const mins = Number($('hostStarts').value);
  const note = $('hostNote').value.trim();
  const what = type === 'training' ? 'a training session' : 'a shift';
  const tail = type === 'training' ? 'Join the Training Centre to take part.' : 'Come and work at the cafe.';
  $('hostPreview').textContent = `In game: "${hostNameShown()} is hosting ${what}${mins ? ` in ${mins} minutes` : ''}! ${tail}${note ? ` ${note}` : ''}"`;
}

// ---------------------------------------------------------------- add-ons

let addonInfo = null;

/** One settings box, built from the add-on's field list. */
function addonField(f, value, info) {
  const wrap = el('label', '', 'field');
  wrap.dataset.key = f.key;
  wrap.dataset.type = f.type;
  const title = el('span', f.label);
  const pick = (list, prefix = '') => {
    const sel = document.createElement('select');
    const none = el('option', '— None —');
    none.value = '';
    sel.append(none, ...list.map((x) => Object.assign(el('option', `${prefix}${x.name}`), { value: x.id })));
    if (value && !list.some((x) => x.id === value)) sel.append(Object.assign(el('option', `(not found: ${value})`), { value }));
    sel.value = value || '';
    return sel;
  };
  let input;
  if (f.type === 'toggle') {
    wrap.className = 'switch-row';
    input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(value);
    wrap.append(input, document.createTextNode(` ${f.label}`));
    if (f.help) wrap.append(el('span', f.help, 'field-help'));
    return wrap;
  }
  wrap.append(title);
  if (f.type === 'channel') input = pick(info.channels, '#');
  else if (f.type === 'category') input = pick(info.categories);
  else if (f.type === 'role') input = pick(info.roles, '@');
  else if (f.type === 'guild') {
    input = pick(info.guilds || []);
    input.options[0].textContent = (info.guilds || []).length ? '— None —' : '— The bot is only in this server —';
  } else if (f.type === 'hrrole') {
    const g = (info.guilds || []).find((x) => x.id === info.currentHr);
    input = pick(g ? g.roles : [], '@');
    input.dataset.hrrole = '1';
    if (!g) input.options[0].textContent = '— Pick the second server first —';
  }
  else if (f.type === 'select') {
    input = document.createElement('select');
    input.append(...f.options.map(([k, label]) => Object.assign(el('option', label), { value: k })));
    input.value = String(value);
  } else if (f.type === 'number') {
    input = document.createElement('input');
    input.type = 'number';
    input.min = f.min;
    input.max = f.max;
    input.value = value;
  } else if (f.type === 'time') {
    input = document.createElement('input');
    input.type = 'time';
    input.value = value;
  } else if (f.type === 'textarea' || f.type === 'lines') {
    input = document.createElement('textarea');
    input.rows = f.type === 'lines' ? 5 : 3;
    input.value = f.type === 'lines' ? (value || []).join('\n') : value || '';
  } else if (f.type === 'channels') {
    input = el('div', '', 'roles-pick');
    const chosen = new Set(value || []);
    for (const ch of info.channels) {
      const l = el('label');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.value = ch.id;
      c.checked = chosen.has(ch.id);
      l.append(c, document.createTextNode(` #${ch.name}`));
      input.append(l);
    }
    if (!info.channels.length) input.append(el('span', 'No channels found.', 'muted small'));
  } else if (f.type === 'roles') {
    input = el('div', '', 'roles-pick');
    const chosen = new Set(value || []);
    for (const r of info.roles) {
      const l = el('label');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.value = r.id;
      c.checked = chosen.has(r.id);
      l.append(c, document.createTextNode(` @${r.name}`));
      input.append(l);
    }
    if (!info.roles.length) input.append(el('span', 'No roles found.', 'muted small'));
  } else if (f.type === 'rolemap') {
    input = el('div', '', 'rolemap');
    for (const g of info.groupRoles) {
      input.append(el('span', `${g.name} (rank ${g.rank})`));
      const sel = pick(info.roles, '@');
      sel.value = (value || {})[String(g.rank)] || '';
      sel.dataset.rank = String(g.rank);
      input.append(sel);
    }
    if (!info.groupRoles.length) input.append(el('span', "Couldn't load your Roblox group's ranks.", 'muted small'));
  } else {
    input = document.createElement('input');
    input.maxLength = f.max || 200;
    input.value = value || '';
  }
  wrap.append(input);
  if (f.help) wrap.append(el('span', f.help, 'field-help'));
  return wrap;
}

/** Reads a settings box back. */
function addonValue(wrap) {
  const t = wrap.dataset.type;
  if (t === 'toggle') return wrap.querySelector('input').checked;
  if (t === 'roles' || t === 'channels') return [...wrap.querySelectorAll('input:checked')].map((c) => c.value);
  if (t === 'rolemap') return Object.fromEntries([...wrap.querySelectorAll('select')].map((sel) => [sel.dataset.rank, sel.value]));
  if (t === 'lines') return wrap.querySelector('textarea').value.split('\n').map((x) => x.trim()).filter(Boolean);
  if (t === 'number') return Number(wrap.querySelector('input').value);
  const box = wrap.querySelector('select, textarea, input');
  return box ? box.value : '';
}

const RUN_BUTTONS = {
  rolesync: 'Sync everyone now',
  highlights: 'Post highlights now',
  backups: 'Back up now',
  health: 'Check now',
  gamewatch: 'Check now',
  joinscreen: 'Check join requests now',
};

const EXTRA_RUN_BUTTONS = {
  rolesync: [['createroles', 'Create missing roles', 'Make a Discord role for every Roblox rank that doesn\'t have one yet? Save your settings first if you changed which ranks. Roles that already exist are left alone.']],
};

/** Add-ons page, main server: which other Discord servers the bot is used in. */
async function drawServersCard() {
  const d = await api('/api/servers');
  serverInfo = d;
  $('serverInvite').parentElement.hidden = !d.inviteUrl; // the whole sentence, not just the link
  if (d.inviteUrl) $('serverInvite').href = d.inviteUrl;
  const rows = d.servers.map((x) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    text.append(el('strong', x.name), document.createTextNode(`${x.members ? ` · ${x.members} members` : ''}${x.main ? ' · main server (settings.txt)' : ''}${x.fromSettings ? ' · always on (EXTRA_SERVER_IDS in settings.txt)' : ''}`));
    li.append(text);
    if (!x.main) {
      const sw = el('label', '', 'switch');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = x.enabled;
      box.setAttribute('aria-label', `Use the bot in ${x.name}`);
      if (x.fromSettings) box.disabled = true;
      sw.append(box, el('span', x.enabled ? 'On' : 'Off'));
      box.addEventListener('change', async () => {
        box.disabled = true;
        try {
          const r = await api('/api/servers', { op: 'enable', id: x.id, enabled: box.checked });
          toast(r.message, true);
          await loadServerPicker();
          await drawServersCard();
        } catch (err) {
          box.checked = !box.checked;
          toast(err.message, false);
        } finally {
          box.disabled = Boolean(x.fromSettings);
        }
      });
      li.append(sw);
    }
    return li;
  });
  if (d.servers.length < 2) rows.push(el('li', 'The bot is only in your main server so far.', 'muted'));
  $('serverList').replaceChildren(...rows);
}

/** Add-ons page, an extra server: its mod roles and channels. */
function drawServerSettings(info) {
  const s = info.serverSettings;
  const main = info.server.main;
  $('serverSettingsTitle').textContent = `Roles and channels for ${info.server.name}`;
  $('serverSettingsAbout').textContent = main
    ? (s.fromFile
      ? 'Who can use the bot\'s commands here, and where it posts. These came from settings.txt. Change them here and save: the dashboard is used from then on, straight away, with no restart.'
      : 'Who can use the bot\'s commands here, and where it posts. Set on the dashboard (settings.txt is no longer used for these). Changes work straight away.')
    : 'Who can use the bot\'s commands in this server, and where it posts. Shift and training announcements always go to your main server.';
  $('serverSettingsReset').hidden = !main || s.fromFile;
  const fields = [
    { key: 'modRoleIds', type: 'roles', label: 'Moderator roles (full access to the bot\'s commands)' },
    { key: 'rankingRoleIds', type: 'roles', label: 'Ranking roles (can promote and demote)' },
    { key: 'hostRoleIds', type: 'roles', label: 'Host roles (can host, claim and conclude shifts) - none ticked = the two above' },
    { key: 'logChannelId', type: 'channel', label: main ? 'Log channel' : 'Log channel (empty = your main server\'s log channel)' },
    { key: 'announcementChannelId', type: 'channel', label: main ? 'Announcement channel (/announce, shifts and training)' : 'Announcement channel (for /announce)' },
  ];
  if (!main) fields.push({ key: 'copyAllLogs', type: 'toggle', label: 'Copy every log from all your servers into this log channel', help: 'Bans, kicks, ranks, shift and training claims, game actions and more from your main server are copied here too (marked with which server they came from). Pick a log channel above for this to work.' });
  if (main) {
    fields.push(
      { key: 'sessionReminderChannelId', type: 'channel', label: 'Session reminder channel (pings 20 minutes before; optional)' },
      { key: 'shiftPingRoleId', type: 'role', label: 'Role to ping when a shift starts (optional)' },
      { key: 'trainingPingRoleId', type: 'role', label: 'Role to ping when training starts (optional)' },
    );
  }
  $('serverSettingsForm').replaceChildren(...fields.map((f) => addonField(f, s[f.key], info)));
  const noRoles = !main && !(s.modRoleIds || []).length && !(s.rankingRoleIds || []).length && !(s.hostRoleIds || []).length;
  if (noRoles) $('serverSettingsForm').prepend(el('p', `⚠️ No roles ticked yet, so in ${info.server.name} only people with Administrator can use the bot's staff commands. Tick your staff roles below, then press Save.`, 'warn-text server-noroles'));
  $('sharedNote').textContent = info.shared.length ? `Shared with your main server, so set there: ${info.shared.join(', ')}.` : '';
}

async function loadAddons() {
  const info = await api('/api/addons');
  addonInfo = info;
  $('serversCard').hidden = !info.server.main;
  $('serverSettingsCard').hidden = !info.canEditServer;
  if (info.server.main) await drawServersCard().catch((err) => toast(err.message, false));
  if (info.canEditServer) drawServerSettings(info);
  else if (!info.server.main) $('sharedNote').textContent = '';
  const notes = [];
  if (info.intents && !info.intents.members && info.addons.some((a) => a.name === 'welcome' && a.enabled)) notes.push('Welcome messages are on, but the bot started without Server Members Intent. Switch it on in the Discord Developer Portal (your app > Bot > Privileged Gateway Intents), then restart the bot.');
  if (info.intents && !info.intents.content && info.addons.some((a) => a.name === 'tickets' && a.enabled)) notes.push('Tickets are on, but the bot started without Message Content Intent, so saved copies of tickets won\'t include the messages. Switch it on in the Discord Developer Portal, then restart the bot.');
  $('addonsNote').hidden = !notes.length;
  $('addonsNote').textContent = notes.join(' ');
  const cards = [];
  const order = [...info.addons.filter((a) => !a.builtIn), ...info.addons.filter((a) => a.builtIn)];
  for (const a of order) {
    const card = el('section', '', `card addon${a.enabled ? ' on' : ''}`);
    card.dataset.addon = a.name;
    const head = el('div', '', 'addon-head');
    const h = el('h3', a.title);
    if (a.builtIn) h.append(el('span', 'Built in', 'tag full'));
    const sw = el('label', '', 'switch');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = a.enabled;
    box.setAttribute('aria-label', `${a.title} on or off`);
    const word = el('span', a.enabled ? 'On' : 'Off');
    sw.append(box, word);
    box.addEventListener('change', async () => {
      box.disabled = true;
      try {
        const r = await api('/api/addons', { name: a.name, enabled: box.checked });
        toast(r.message, true);
        await loadAddons();
      } catch (err) {
        box.checked = !box.checked;
        toast(err.message, false);
      } finally {
        box.disabled = false;
      }
    });
    head.append(h, sw);
    card.append(head, el('p', a.about, 'muted small'));
    if (a.commands.length) card.append(el('p', `Discord: ${a.commands.map((c) => `/${c}`).join(', ')}`, 'small'));
    if (a.needs) card.append(el('p', a.needs, 'needs'));
    if (a.name === 'backups' && info.backups.length) card.append(el('p', `Latest: ${info.backups.slice(0, 3).join(', ')} (in the backups folder next to data)`, 'small muted'));
    if (a.name === 'health' && info.health) card.append(el('p', `Last check: Roblox login ${info.health.cookie === false ? '❌' : '✅'} · API key ${info.health.apikey === null ? 'not set up' : info.health.apikey === false ? '❌' : '✅'}${info.health.at ? ` · ${when(info.health.at)}` : ''}`, 'small'));
    const details = document.createElement('details');
    if (!a.enabled && a.fields.some((f) => f.required && !a.settings[f.key])) details.open = true;
    details.append(el('summary', 'Settings'));
    const form = el('div', '', 'stack spaced');
    info.currentHr = a.settings.hrServerId || '';
    for (const f of a.fields) form.append(addonField(f, a.settings[f.key], info));
    // Changing the second server refreshes its role lists.
    const guildBox = form.querySelector('[data-type="guild"] select');
    if (guildBox) {
      guildBox.addEventListener('change', () => {
        const g = (info.guilds || []).find((x) => x.id === guildBox.value);
        for (const sel of form.querySelectorAll('select[data-hrrole]')) {
          const none = el('option', g ? '— None —' : '— Pick the second server first —');
          none.value = '';
          sel.replaceChildren(none, ...(g ? g.roles : []).map((r) => Object.assign(el('option', `@${r.name}`), { value: r.id })));
          sel.value = '';
        }
      });
    }
    if (a.name === 'rolesync' && info.inviteUrl) {
      const p = el('p', 'Second server not in the list? ', 'small muted');
      const link = el('a', 'Add the bot to it');
      link.href = info.inviteUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      p.append(link, document.createTextNode(', then come back and press Refresh.'));
      form.append(p);
    }
    const buttons = el('div', '', 'buttons spaced');
    const save = el('button', 'Save settings', 'primary');
    save.type = 'button';
    save.addEventListener('click', async () => {
      const settings = Object.fromEntries([...form.querySelectorAll('[data-key]')].map((w) => [w.dataset.key, addonValue(w)]));
      save.disabled = true;
      try {
        const r = await api('/api/addons', { name: a.name, settings });
        toast(r.message, true);
      } catch (err) {
        toast(err.message, false);
      } finally {
        save.disabled = false;
      }
    });
    buttons.append(save);
    for (const [what, label, ask] of EXTRA_RUN_BUTTONS[a.name] || []) {
      const b = el('button', label);
      b.type = 'button';
      b.addEventListener('click', () => doAction('addonrun', { what }, ask, b));
      buttons.append(b);
    }
    if (RUN_BUTTONS[a.name]) {
      const run = el('button', RUN_BUTTONS[a.name]);
      run.type = 'button';
      run.addEventListener('click', () => doAction('addonrun', { what: a.name }, null, run));
      buttons.append(run);
    }
    form.append(buttons);
    details.append(form);
    card.append(details);
    cards.push(card);
  }
  $('addonList').replaceChildren(...cards);
}

// ---------------------------------------------------------------- staff activity

let activityData = null;

function drawStaffActivity() {
  const d = activityData;
  if (!d) return;
  const q = $('actFilter').value.trim().toLowerCase();
  const tbody = $('actRows');
  if (!d.attendance) {
    $('actNote').textContent = 'Turn on the "Shift attendance and quotas" add-on (Add-ons page) to track who works each shift.';
    tbody.replaceChildren();
  } else if (d.report && d.report.error) {
    $('actNote').textContent = `Couldn't work out the report: ${d.report.error}`;
    tbody.replaceChildren();
  } else {
    const r = d.report;
    $('actNote').textContent = `${r.quota ? `Quota: ${r.quota} session${r.quota === 1 ? '' : 's'} a week (hosted, or in game for ${r.minMinutes}+ minutes).` : 'No quota set.'} ${r.rows.filter((x) => x.status === 'met').length} met, ${r.rows.filter((x) => x.status === 'short').length} short, ${r.rows.filter((x) => x.status === 'leave').length} on leave.${r.partial ? ' Some ranks have over 100 members, so the list may be incomplete.' : ''}`;
    const rows = r.rows.filter((x) => !q || x.name.toLowerCase().includes(q) || x.roleName.toLowerCase().includes(q));
    tbody.replaceChildren(...rows.map((x) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      nameTd.append(playerLink(x.name, x.id));
      const status = { met: ['Met', 'status-met'], short: ['Short', 'status-short'], leave: ['On leave', 'status-leave'], none: ['-', ''] }[x.status];
      const statusTd = el('td', status[0], status[1]);
      tr.append(nameTd, el('td', x.roleName), el('td', `${x.sessions}${r.quota ? `/${r.quota}` : ''}`), el('td', String(x.hosted)), el('td', x.minutes ? `${Math.floor(x.minutes / 60)}h ${String(x.minutes % 60).padStart(2, '0')}m` : '-'), statusTd);
      return tr;
    }));
    if (!rows.length) {
      const tr = document.createElement('tr');
      const td = el('td', q ? 'Nobody matches.' : 'No staff found. Check the staff ranks in the attendance add-on.', 'muted');
      td.colSpan = 6;
      tr.append(td);
      tbody.replaceChildren(tr);
    }
  }
  // leave
  $('loaNote').textContent = d.loa ? 'Staff ask with /loa request in Discord. Approve or deny here, or with the buttons in your LOA channel.' : 'Turn on the "Leave of absence" add-on to let staff ask for leave with /loa.';
  fillList($('loaList'), d.leave, (x) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    if (x.robloxId) text.append(playerLink(x.name, x.robloxId));
    else text.append(el('strong', x.name));
    text.append(document.createTextNode(` · ${new Date(x.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} → ${new Date(x.end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} (${x.days} day${x.days === 1 ? '' : 's'}) · ${x.reason || 'No reason'} · `), el('strong', x.statusText));
    if (x.decidedBy) text.append(document.createTextNode(` by ${x.decidedBy}`));
    li.append(text);
    const right = el('span', '', 'row-buttons');
    if (can('ranks') && x.status === 'pending') {
      const ok = el('button', 'Approve', 'primary');
      ok.type = 'button';
      ok.addEventListener('click', () => doAction('loadecide', { id: x.id, approve: true }, null, ok, loadStaffActivity));
      const no = el('button', 'Deny', 'warn');
      no.type = 'button';
      no.addEventListener('click', () => doAction('loadecide', { id: x.id, approve: false }, `Deny ${x.name}'s leave?`, no, loadStaffActivity));
      right.append(ok, no);
    } else if (can('ranks') && x.status === 'approved') {
      const end = el('button', 'End early');
      end.type = 'button';
      end.addEventListener('click', () => doAction('loaend', { id: x.id }, `End ${x.name}'s leave now?`, end, loadStaffActivity));
      right.append(end);
    }
    li.append(right);
    return li;
  }, 'No leave requests.');
  fillList($('attList'), d.sessions, (x) => {
    const li = el('li', undefined, 'slot');
    const top = el('div', '', 'slot-top');
    top.append(el('span', `${x.label} · ${new Date(x.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · host ${x.host}${x.endedAt ? '' : ' · running now'}`, 'list-text'), el('span', `${x.attended.length} attended`, 'when'));
    li.append(top);
    const team = el('div', '', 'team');
    for (const a of x.attended.slice(0, 40)) {
      const chip = el('span', '', 'spot');
      chip.append(playerLink(a.name, a.id), el('span', ` ${a.minutes}m`, 'role'));
      team.append(chip);
    }
    if (!x.attended.length) team.append(el('span', 'Nobody recorded (the game needs the latest GameModeration).', 'muted small'));
    li.append(team);
    return li;
  }, d.attendance ? 'No sessions yet.' : 'Turn on the attendance add-on to see this.');
}

async function loadStaffActivity() {
  activityData = await api('/api/staffactivity');
  drawStaffActivity();
}

// ---------------------------------------------------------------- applications & tickets

let appsData = null;

function drawApps() {
  const d = appsData;
  if (!d) return;
  const f = $('appFilter').value;
  $('appNote').textContent = d.on.applications ? 'People apply with /apply in Discord. Accept or deny here, or with the buttons in your review channel. They get a DM either way.' : 'Turn on the "Staff applications" add-on to let people apply with /apply.';
  fillList($('appList'), d.applications.filter((a) => !f || a.status === f), (a) => {
    const li = el('li', undefined, 'slot');
    const top = el('div', '', 'slot-top');
    const text = el('span', '', 'list-text');
    if (a.robloxId) text.append(playerLink(a.name, a.robloxId));
    else text.append(el('strong', a.name));
    text.append(document.createTextNode(` · ${a.discordTag} · ${a.title} · `), el('strong', a.statusText));
    if (a.decidedBy) text.append(document.createTextNode(` by ${a.decidedBy}`));
    top.append(text, el('span', when(a.created), 'when'));
    li.append(top);
    const dl = el('dl', '', 'answers');
    for (const qa of a.answers) dl.append(el('dt', qa.q), el('dd', qa.a));
    const det = document.createElement('details');
    det.append(el('summary', 'Answers'), dl);
    if (a.status === 'pending') det.open = true;
    li.append(det);
    if (a.status === 'pending' && can('ranks')) {
      const row = el('div', '', 'buttons spaced');
      const yes = el('button', 'Accept', 'primary');
      yes.type = 'button';
      yes.addEventListener('click', () => doAction('appdecide', { id: a.id, accept: true, note: '' }, `Accept ${a.name}'s application? They'll get a DM.`, yes, loadApps));
      const no = el('button', 'Deny', 'warn');
      no.type = 'button';
      no.addEventListener('click', () => doAction('appdecide', { id: a.id, accept: false, note: '' }, `Deny ${a.name}'s application? They'll get a DM.`, no, loadApps));
      row.append(yes, no);
      li.append(row);
    }
    return li;
  }, f === 'pending' ? 'No applications waiting.' : 'No applications.');
  $('ticketNote').textContent = d.on.tickets ? 'Members open tickets with /ticket in Discord.' : 'Turn on the "Tickets" add-on to let members open tickets with /ticket.';
  fillList($('ticketList'), d.tickets, (t) => {
    const li = el('li');
    li.dataset.commentId = String(t.id);
    li.classList.add('ticket-row');
    const text = el('span', '', 'list-text');
    text.append(el('strong', `#${t.id} ${t.typeText}`), document.createTextNode(` · ${t.discordTag} · ${t.details.slice(0, 120)}${t.details.length > 120 ? '…' : ''}`));
    if (t.status !== 'open') text.append(document.createTextNode(` · closed${t.closedBy ? ` by ${t.closedBy}` : ''}`));
    li.append(text);
    const right = el('span', '', 'row-buttons');
    right.append(el('span', when(t.created), 'when'));
    if (t.transcript && (can('lists') || can('discordtools'))) {
      const r = el('button', 'Read');
      r.type = 'button';
      r.addEventListener('click', async () => {
        try {
          const x = await api(`/api/transcript?id=${encodeURIComponent(t.id)}`);
          showTranscript(`Ticket #${t.id}`, x.text);
        } catch (err) {
          toast(err.message, false);
        }
      });
      right.append(r);
    }
    if (t.status === 'open' && t.channelId) {
      const a = el('a', 'Open in Discord');
      a.href = `https://discord.com/channels/${d.serverId}/${t.channelId}`;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      right.append(a);
      if (can('discordtools')) {
        const c = el('button', 'Close', 'warn');
        c.type = 'button';
        c.addEventListener('click', () => doAction('ticketclose', { id: t.id }, `Close ticket ${t.id}? A copy is saved and the channel is deleted.`, c, loadApps));
        right.append(c);
      }
    }
    li.append(right);
    return li;
  }, 'No tickets yet.');
  if (window.PERSONAL && (can('lists') || can('discordtools'))) window.PERSONAL.attachComments($('ticketList'), 'ticket').catch(() => {});
}

/** Shows a saved ticket transcript in a pop-up you can scroll and copy. */
function showTranscript(title, text) {
  const old = document.getElementById('transcriptBox');
  if (old) old.remove();
  const box = el('div', '', 'transcript-box');
  box.id = 'transcriptBox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', title);
  const inner = el('div', '', 'transcript-inner card');
  const head = el('div', '', 'card-head');
  head.append(el('h3', title));
  const close = el('button', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => box.remove());
  head.append(close);
  const pre = el('pre', text, 'transcript-text');
  inner.append(head, pre);
  box.append(inner);
  box.addEventListener('click', (e) => { if (e.target === box) box.remove(); });
  document.body.append(box);
}

async function loadApps() {
  appsData = await api('/api/applications');
  drawApps();
}

// ---------------------------------------------------------------- how long things have been going

/** "1h 5m" / "12 minutes" since a time. */
function since(ms, now = Date.now()) {
  const mins = Math.max(0, Math.floor((now - ms) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (!mins) return 'under a minute';
  return `${mins} minute${mins === 1 ? '' : 's'}`;
}

/** A span that keeps counting up (or down to the start) on its own. */
function liveTime(startMs) {
  const span = el('span', '', 'running-time');
  span.dataset.since = String(startMs);
  span.textContent = timerText(startMs);
  return span;
}
function timerText(startMs) {
  const now = Date.now();
  if (startMs > now) {
    const mins = Math.ceil((startMs - now) / 60_000);
    return `starts in ${mins} minute${mins === 1 ? '' : 's'}`;
  }
  return `going for ${since(startMs, now)}`;
}
setInterval(() => {
  for (const span of document.querySelectorAll('[data-since]')) span.textContent = timerText(Number(span.dataset.since));
}, 15_000);

/** Shifts and training running now, with how long they've been going. */
function fillRunning(ul, rows, emptyText) {
  fillList(ul, rows, (r) => {
    const li = el('li', undefined, 'slot');
    const top = el('div', '', 'slot-top');
    const text = el('span', '', 'list-text');
    text.append(el('strong', `🟢 ${r.label}`), document.createTextNode(' · '), liveTime(r.startsAt), document.createTextNode(` · started ${new Date(r.startsAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${r.note ? ` · ${r.note}` : ''}`));
    top.append(text);
    if (can('host')) {
      const right = el('span', '', 'row-buttons');
      const b = el('button', `Conclude ${r.type === 'training' ? 'training' : 'shift'}`, 'primary');
      b.type = 'button';
      b.addEventListener('click', async () => {
        await doAction('endsession', { type: r.type, host: r.host && r.host.id ? r.host.name : '', note: '' }, `Conclude the ${r.label.toLowerCase()}? Everyone in the game and the announcements channel is told it has finished.`, b, loadSessionsPage);
      });
      right.append(b);
      top.append(right);
    }
    li.append(top);
    const team = el('div', '', 'team');
    const chip = (label, p) => {
      const c = el('span', '', 'spot');
      c.append(el('span', `${label}:`, 'role'), document.createTextNode(' '));
      if (p && p.id) c.append(playerLink(p.name, p.id));
      else c.append(document.createTextNode(p ? p.name : '-'));
      team.append(c);
    };
    chip('Host', r.host);
    if (r.cohost) chip('Co-host', r.cohost);
    for (const h of r.helpers || []) chip('Helper', h);
    li.append(team);
    return li;
  }, emptyText);
}

// ---------------------------------------------------------------- who's in game now

let liveData = null;

async function loadLive(fresh = false) {
  liveData = await api(`/api/live${fresh ? '?fresh=1' : ''}`);
  drawLive();
}

function drawLive() {
  const box = $('liveGames');
  if (!liveData) return;
  if (!liveData.gameOn) {
    $('liveSummary').textContent = 'Game features are off (no ROBLOX_API_KEY in settings.txt).';
    box.replaceChildren();
    return;
  }
  const q = $('liveFilter').value.trim().toLowerCase();
  const total = liveData.games.reduce((n, g) => n + g.servers.reduce((m, s) => m + s.players.length, 0), 0);
  const found = q ? liveData.games.reduce((n, g) => n + g.servers.reduce((m, s) => m + s.players.filter((p) => p.name.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q)).length, 0), 0) : 0;
  $('liveSummary').textContent = `${num(total)} player${total === 1 ? '' : 's'} in game, updated ${new Date(liveData.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.${q ? ` ${found ? `Found ${found} matching "${q}".` : `Nobody matching "${q}" is in game.`}` : ''} Tap a name to open the player.`;
  box.replaceChildren(...liveData.games.map((g) => {
    const wrap = el('div', '', 'live-game');
    const players = g.servers.reduce((m, s) => m + s.players.length, 0);
    const head = el('h4', g.name);
    head.append(el('span', g.servers.length ? `${g.servers.length} server${g.servers.length === 1 ? '' : 's'} · ${players} player${players === 1 ? '' : 's'}` : '', 'muted small'));
    wrap.append(head);
    if (g.error) {
      wrap.append(el('p', `Couldn't read this game: ${g.error}`, 'warn-note'));
      return wrap;
    }
    if (!g.servers.length) {
      wrap.append(el('p', g.reporting ? 'No servers running.' : 'No servers running, or this game hasn\'t got the new GameModeration yet (put it in and publish).', 'muted small'));
      return wrap;
    }
    g.servers.forEach((s, i) => {
      const matches = q ? s.players.filter((p) => p.name.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q)) : s.players;
      if (q && !matches.length) return;
      const server = el('div', '', 'live-server');
      const sh = el('div', '', 'live-server-head');
      const left = el('span');
      left.append(el('strong', `Server ${i + 1}${s.private ? ' (private)' : ''}`), document.createTextNode(` · ${s.players.length}${s.max ? `/${s.max}` : ''} players`));
      sh.append(left, el('span', s.started ? `up ${since(s.started)}` : ''));
      server.append(sh);
      const list = el('div', '', 'live-players');
      for (const p of s.players) {
        const isMatch = q && matches.includes(p);
        if (q && !isMatch) continue;
        const b = el('button', p.displayName && p.displayName !== p.name ? `${p.displayName} (@${p.name})` : `@${p.name}`, isMatch ? 'match' : '');
        b.type = 'button';
        b.title = p.joined ? `In this server for ${since(p.joined)}` : '';
        if (p.joined) b.append(el('span', since(p.joined), 'since'));
        b.addEventListener('click', () => openPlayer(String(p.id)));
        if (window.FEATURES) {
          const chip = el('span', '', 'player-chip live-chip');
          chip.append(b, window.FEATURES.menuButton(p.name, p.id, { inGame: true }));
          list.append(chip);
        } else list.append(b);
      }
      if (!s.players.length) list.append(el('span', 'Empty', 'muted small'));
      server.append(list);
      wrap.append(server);
    });
    return wrap;
  }));
}

// ---------------------------------------------------------------- end and book sessions

/** One line about a player's quiz, for the Players section. */
function quizLine(q) {
  if (!q) return 'Unknown';
  const parts = [];
  if (q.blacklisted) parts.push(`Blacklisted${q.blacklisted.reason ? ` (${q.blacklisted.reason})` : ''}`);
  if (!q.available) {
    if (!parts.length) parts.push(q.error ? `Couldn't check: ${q.error}` : 'Quiz Centre not set up');
    return parts.join(' · ');
  }
  if (!q.taken) parts.push('Not taken yet');
  else {
    parts.push(q.summary);
    if (q.lastScore !== null && q.lastScore !== undefined) parts.push(`last score ${q.lastScore}`);
    parts.push(`${q.attempts} attempt${q.attempts === 1 ? '' : 's'}`);
    if (q.passedAt) parts.push(`passed ${day(q.passedAt)}`);
  }
  return parts.join(' · ');
}

const NOTICE_TEXT = (m) => (m ? `${m} minutes before it starts` : 'At the start time');

function fillSessionPickers(o) {
  if (!o.sessionTypes) return;
  if (!$('bookType').options.length) $('bookType').replaceChildren(...o.sessionTypes.map((t) => Object.assign(el('option', t.label), { value: t.key })));
  if (!$('bookHelpers').options.length) {
    $('bookHelpers').replaceChildren(...[0, 1, 2, 3, 4, 5, 6, 8, 10].map((n) => Object.assign(el('option', n ? `${n} helper spot${n === 1 ? '' : 's'}` : 'No helper spots'), { value: String(n) })));
    $('bookHelpers').value = '2';
  }
  const notice = $('bookNotice');
  if (!notice.options.length) {
    notice.replaceChildren(...(o.noticeOptions || [0, 15]).map((m) => Object.assign(el('option', NOTICE_TEXT(m)), { value: String(m) })));
    notice.value = (o.noticeOptions || []).includes(15) ? '15' : '0';
  }
  if (!$('bookAt').value) {
    // Default: the next full hour, at least 30 minutes away
    const d = new Date(Date.now() + 30 * 60_000);
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    $('bookAt').value = localInputValue(d);
  }
  for (const input of document.querySelectorAll('.book-time')) input.min = localInputValue(new Date());
  showBookPreview();
}

/** "2026-12-01T19:00" for a datetime-local box, in this device's time. */
function localInputValue(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Every start time typed in the Book card, soonest first. */
function bookTimes() {
  const out = [];
  for (const input of document.querySelectorAll('.book-time')) {
    if (!input.value) continue;
    const t = new Date(input.value).getTime();
    if (Number.isFinite(t)) out.push(t);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Adds another time box, two hours after the last one. */
function addBookTime() {
  const rows = document.querySelectorAll('.book-time');
  if (rows.length >= 10) return toast('Up to 10 times at once.', false);
  const last = bookTimes().at(-1);
  const row = el('div', undefined, 'time-row');
  const input = document.createElement('input');
  input.type = 'datetime-local';
  input.className = 'book-time';
  input.setAttribute('aria-label', `Start time ${rows.length + 1}`);
  input.min = localInputValue(new Date());
  if (last) input.value = localInputValue(new Date(last + 2 * 3_600_000));
  const x = el('button', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Remove this time');
  x.addEventListener('click', () => { row.remove(); showBookPreview(); });
  input.addEventListener('change', showBookPreview);
  input.addEventListener('input', showBookPreview);
  row.append(input, x);
  $('bookTimes').append(row);
  showBookPreview();
}

const longWhen = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function showBookPreview() {
  const times = bookTimes();
  const type = $('bookType').selectedOptions[0];
  $('bookHost').disabled = $('bookOpen').checked;
  if (!times.length || !type) {
    $('bookPreview').textContent = '';
    return;
  }
  const mins = Number($('bookNotice').value);
  const open = $('bookOpen').checked;
  const host = open ? 'host open for staff to claim' : `hosted by ${$('bookHost').value.trim() || (me && me.roblox) || (me && me.name) || 'you'}`;
  const helpers = Number($('bookHelpers').value);
  const what = times.length === 1 ? `${type.textContent}, ${longWhen(times[0])}` : `${times.length} × ${type.textContent.toLowerCase()}: ${times.map((t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })).join(', ')}`;
  const repeat = $('bookRepeat').value;
  const repeatText = repeat === 'daily' ? ' Repeats every day.' : repeat === 'weekly' ? ' Repeats every week.' : '';
  $('bookPreview').textContent = `${what}. ${host[0].toUpperCase()}${host.slice(1)}${helpers ? `, ${helpers} helper spot${helpers === 1 ? '' : 's'}` : ''}. Announced ${mins ? `${mins} minutes before ${times.length === 1 ? 'it starts' : 'each one'}` : `when ${times.length === 1 ? 'it starts' : 'each one starts'}`}.${repeatText} Everyone who claims a spot gets a reminder ${(hostInfo && hostInfo.reminderMinutes) || 20} minutes before.`;
}

const isMe = (p) => Boolean(p && me && me.robloxId && Number(p.id) === Number(me.robloxId));

/** Booked slots: when, who has claimed each spot, and Claim / Give up / remove buttons. */
const dayName = (ms) => {
  const d = new Date(ms);
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86_400_000);
  const same = (a, b) => a.toDateString() === b.toDateString();
  const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return same(d, today) ? `Today · ${date}` : same(d, tomorrow) ? `Tomorrow · ${date}` : date;
};
const timeOnly = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function fillBooked(ul, rows, emptyText, withButtons = true) {
  // A heading for each day, then that day's slots
  const entries = [];
  let lastDay = '';
  for (const b of rows) {
    const d = new Date(b.at).toDateString();
    if (d !== lastDay) entries.push({ dayHead: dayName(b.at) });
    lastDay = d;
    entries.push(b);
  }
  fillList(ul, entries, (b) => {
    if (b.dayHead) return el('li', b.dayHead, 'day-head');
    const li = el('li', undefined, 'slot');
    const top = el('div', '', 'slot-top');
    const text = el('span', '', 'list-text');
    text.append(el('strong', `${timeOnly(b.at)} ${b.label}`), document.createTextNode(b.note ? ` · ${b.note}` : ''));
    if (b.repeat) text.append(el('span', b.repeat === 'daily' ? 'Daily' : 'Weekly', 'tag full'));
    if (b.announced) text.append(el('span', 'Announced', 'tag moderator'));
    if (!b.host && !b.announced) text.append(el('span', 'Needs a host', 'tag helper'));
    top.append(text);
    const right = el('span', '', 'row-buttons');
    right.append(el('span', b.notice ? `announced ${b.notice} min before` : 'announced at start', 'when'));
    const canAct = withButtons && can('host');
    if (canAct) {
      const x = el('button', b.repeat ? 'Cancel this one' : 'Cancel', 'warn');
      x.type = 'button';
      x.addEventListener('click', () => doAction('cancelsession', { id: b.id }, `Cancel the ${b.label.toLowerCase()} on ${longWhen(b.at)}?${b.repeat ? ' Only this one: the others still go ahead. To stop it repeating, use Stop repeating below.' : ''}`, x, loadSessionsPage));
      right.append(x);
    }
    top.append(right);
    li.append(top);

    // Who has which spot
    const mine = [b.host, b.cohost, ...b.helpers].some(isMe);
    const team = el('div', '', 'team');
    const spot = (role, label, p) => {
      const chip = el('span', '', `spot${p ? '' : ' open'}${isMe(p) ? ' mine' : ''}`);
      chip.append(el('span', `${label}:`, 'role'), document.createTextNode(` ${p ? p.name : 'open'}`));
      if (canAct && p && isMe(p)) {
        const g = el('button', 'Give up');
        g.type = 'button';
        g.addEventListener('click', () => doAction('unclaimslot', { id: b.id }, `Give up your ${label.toLowerCase()} spot on the ${b.label.toLowerCase()} on ${longWhen(b.at)}?`, g, loadSessionsPage));
        chip.append(g);
      } else if (canAct && p && can('accounts')) {
        const x = el('button', '✕');
        x.type = 'button';
        x.title = `Remove ${p.name}`;
        x.setAttribute('aria-label', `Remove ${p.name}`);
        x.addEventListener('click', () => doAction('removeclaim', { id: b.id, personId: p.id ? String(p.id) : '', personName: p.name, reason: '' }, `Take ${p.name} off the ${label.toLowerCase()} spot?`, x, loadSessionsPage));
        chip.append(x);
      } else if (canAct && !p && !mine) {
        const c = el('button', 'Claim', 'primary');
        c.type = 'button';
        c.addEventListener('click', () => doAction('claimslot', { id: b.id, role }, null, c, loadSessionsPage));
        chip.append(c);
      }
      team.append(chip);
    };
    spot('host', 'Host', b.host);
    spot('cohost', 'Co-host', b.cohost);
    for (const h of b.helpers) spot('helper', 'Helper', h);
    for (let n = b.helpers.length; n < b.helperSpots; n++) spot('helper', 'Helper', null);
    li.append(team);
    return li;
  }, emptyText);
}

let sessionsData = null;

function showBooked() {
  if (!sessionsData) return;
  const f = $('bookedFilter').value;
  const rows = sessionsData.booked.filter((b) => {
    if (f === 'shift' || f === 'training') return b.type === f;
    if (f === 'needs') return !b.host && !b.announced;
    if (f === 'mine') return [b.host, b.cohost, ...b.helpers].some(isMe);
    return true;
  });
  fillBooked($('bookedList'), rows, f ? 'Nothing matches.' : 'Nothing booked yet.');
}

async function loadSessionsPage() {
  const s = await api('/api/sessions');
  sessionsData = s;
  fillRunning($('runningList'), s.running || [], 'No shift or training is running right now. Host one below, or book slots.');
  showBooked();
  $('claimHelp').textContent = `Tap Claim to take a spot, or Give up to free it. In Discord: /sessions, /claim and /unclaim. Everyone who claims a spot gets a Discord message ${s.reminderMinutes || 20} minutes before it starts${s.reminderChannel ? ', and a ping in your staff channel' : ''} (they need to have used /verify).`;
  fillList($('ruleList'), s.rules || [], (r) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    text.append(el('strong', r.label), document.createTextNode(` · ${r.text} · ${r.host ? `host ${r.host}` : 'host claimed each time'}${r.helperSpots ? ` · ${r.helperSpots} helper spot${r.helperSpots === 1 ? '' : 's'}` : ''}${r.note ? ` · ${r.note}` : ''}`));
    li.append(text);
    const right = el('span', '', 'row-buttons');
    if (can('host')) {
      const x = el('button', 'Stop repeating', 'warn');
      x.type = 'button';
      x.addEventListener('click', () => doAction('stoprepeat', { id: r.id }, `Stop the ${r.label.toLowerCase()} repeating ${r.text.toLowerCase()}? Its upcoming slots are removed too, including any claims on them.`, x, loadSessionsPage));
      right.append(x);
    }
    li.append(right);
    return li;
  }, 'Nothing repeats. Pick "Every day" or "Every week" when you book.');
  fillList($('sessRecent'), s.recent, (r) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    text.append(el('strong', r.label), document.createTextNode(' · '));
    if (r.hostId) text.append(playerLink(r.host, r.hostId));
    else text.append(document.createTextNode(r.host));
    const ended = r.endedAt ? ` · ended ${new Date(r.endedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
    text.append(document.createTextNode(`${r.source === 'schedule' ? ' · booked' : r.source === 'discord' ? ' · from Discord' : ''}${ended}${r.note ? ` · ${r.note}` : ''}`));
    li.append(text, el('span', when(r.at), 'when'));
    return li;
  }, 'No sessions yet.');
  fillList($('sessTop'), s.top, (t) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    if (t.id) text.append(playerLink(t.name, t.id));
    else text.append(el('strong', t.name));
    text.append(document.createTextNode(` · ${t.shift} shift${t.shift === 1 ? '' : 's'}, ${t.training} training`));
    li.append(text, el('span', String(t.total), 'when'));
    return li;
  }, 'Nobody has hosted in the last 30 days.');
  const open = (s.open || []).map((t) => (t === 'training' ? 'A training session' : 'A shift'));
  $('openNote').textContent = open.length ? `${open.join(' and ')} ${open.length === 1 ? 'is' : 'are'} still running (announced in the last 8 hours and not ended).` : '';
}

// ---------------------------------------------------------------- saved announcement messages

let templates = [];

function fillTemplates(list) {
  templates = list;
  const sel = $('tplPick');
  const picked = sel.value;
  const first = el('option', list.length ? `Saved messages (${list.length})…` : 'No saved messages yet');
  first.value = '';
  sel.replaceChildren(first, ...list.map((t) => Object.assign(el('option', t.name), { value: t.id })));
  sel.value = list.some((t) => t.id === picked) ? picked : '';
  $('tplDelete').hidden = !sel.value || !can('announce');
}

// ---------------------------------------------------------------- watchlist

async function loadWatchlist() {
  const { rows } = await api('/api/watchlist');
  fillList($('watchList'), rows, (w) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    text.append(playerLink(w.name, w.id), document.createTextNode(` · ${w.reason}${w.by ? ` · added by ${w.by}` : ''}`));
    li.append(text);
    const right = el('span', '', 'row-buttons');
    if (w.at) right.append(el('span', day(w.at), 'when'));
    if (can('strikes')) {
      const b = el('button', 'Remove');
      b.type = 'button';
      b.addEventListener('click', () => doAction('unwatch', { user: String(w.id), reason: '' }, `Take @${w.name} off the watchlist?`, b, loadWatchlist));
      right.append(b);
    }
    li.append(right);
    return li;
  }, 'Nobody is on the watchlist.');
}

// ---------------------------------------------------------------- quiz centre

let quizPlayer = null; // { user, quiz } shown in "Check a player's quiz"

async function loadQuiz() {
  const q = await api('/api/quiz');
  $('qNote').textContent = q.note || '';
  const facts = [];
  if (q.game) {
    facts.push(['Game', q.game.name], ['Playing now', num(q.game.playing)], ['Visits', num(q.game.visits)]);
  } else if (q.universeId) {
    facts.push(['Game', `Universe ${q.universeId}`]);
  }
  facts.push(['Blacklisted', num(q.blacklist.length)], ['Waiting for promotion', num(q.pending.filter((x) => !x.done).length)]);
  $('qInfo').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
  if (q.game && q.game.url) {
    const a = el('a', 'Open on Roblox');
    a.href = q.game.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    $('qInfo').append(el('dt', 'Page'), el('dd'));
    $('qInfo').lastChild.append(a);
  }
  fillList($('qBlList'), q.blacklist, (b) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    text.append(playerLink(b.name, b.id), document.createTextNode(`${b.reason ? ` · ${b.reason}` : ''}${b.by ? ` · by ${b.by}` : ''}`));
    li.append(text);
    const right = el('span', '', 'row-buttons');
    if (b.at) right.append(el('span', day(b.at), 'when'));
    if (can('quiz')) {
      const x = el('button', 'Remove');
      x.type = 'button';
      x.addEventListener('click', () => doAction('quizunblacklist', { user: String(b.id), reason: '' }, `Let @${b.name} take the quiz again?`, x, loadQuiz));
      right.append(x);
    }
    li.append(right);
    return li;
  }, 'Nobody is blacklisted.');
  const pendingNote = q.problems && q.problems.length ? q.problems.join(' · ') : null;
  fillList($('qPending'), q.pending, (p) => {
    const li = el('li');
    const text = el('span', '', 'list-text');
    text.append(playerLink(p.name, p.id), document.createTextNode(`${p.score !== null ? ` · ${p.score}/${p.total}` : ''}${p.done ? ' · already ranked' : p.rank !== null ? ` · rank ${p.rank} now` : ''}`));
    li.append(text);
    const right = el('span', '', 'row-buttons');
    if (p.at) right.append(el('span', when(p.at), 'when'));
    if (can('ranks') && !p.done) {
      const b = el('button', 'Promote', 'primary');
      b.type = 'button';
      b.addEventListener('click', () => doAction('quizpromote', { user: String(p.id), reason: 'Passed the Trainee quiz' }, `Promote @${p.name} now?`, b, loadQuiz));
      right.append(b);
    }
    li.append(right);
    return li;
  }, pendingNote || 'Nobody is waiting. Everyone who passed has been promoted.');
  $('qClearRanked').hidden = !can('ranks') || !q.pending.some((x) => x.done);
  // Keep the player shown in "Check a player's quiz" up to date too
  if (quizPlayer) await checkQuizPlayer(String(quizPlayer.user.id)).catch(() => {});
}

async function checkQuizPlayer(query) {
  const r = await api(`/api/quizplayer?q=${encodeURIComponent(query)}`);
  quizPlayer = r;
  const q = r.quiz;
  $('qPlayer').hidden = false;
  $('qPlayerName').textContent = `${r.user.displayName} (@${r.user.name})`;
  const rows = [['Result', q.available ? (q.taken ? q.summary : 'Not taken yet') : (q.error ? `Couldn't check: ${q.error}` : 'Quiz Centre not set up')]];
  if (q.taken) {
    if (q.lastScore !== null && q.lastScore !== undefined) rows.push(['Last score', String(q.lastScore)]);
    rows.push(['Attempts', num(q.attempts)]);
    if (q.lastAttemptAt) rows.push(['Last try', when(q.lastAttemptAt)]);
    if (q.passedAt) rows.push(['Passed', when(q.passedAt)]);
    if (q.promoted !== null && q.passed) rows.push(['Promoted by the game', q.promoted ? 'Yes' : 'No']);
    if (q.language) rows.push(['Language', q.language]);
  }
  rows.push(['Blacklisted', q.blacklisted ? `Yes${q.blacklisted.reason ? ` · ${q.blacklisted.reason}` : ''}${q.blacklisted.by ? ` · by ${q.blacklisted.by}` : ''}` : 'No']);
  $('qRecord').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
  $('qRetake').hidden = !can('quiz') || !q.cooldownUntil;
  $('qBlToggle').hidden = !can('quiz');
  $('qBlToggle').textContent = q.blacklisted ? 'Remove from quiz blacklist' : 'Quiz blacklist';
  $('qBlToggle').className = q.blacklisted ? '' : 'warn';
}

// ---------------------------------------------------------------- restart servers

let shutdownPresets = [];

function fillShutdownOptions(o) {
  if (!o.shutdownPresets) return;
  shutdownPresets = o.shutdownPresets;
  const sel = $('shutdownPreset');
  if (!sel.options.length) {
    sel.replaceChildren(...o.shutdownPresets.map((p) => {
      const opt = el('option', p.label);
      opt.value = p.key;
      return opt;
    }), Object.assign(el('option', 'Write my own message…'), { value: 'custom' }));
    sel.value = o.shutdownPresets[0] ? o.shutdownPresets[0].key : 'custom';
  }
  const secs = $('shutdownSeconds');
  if (!secs.options.length) {
    secs.replaceChildren(...(o.countdowns || [10]).map((n) => Object.assign(el('option', `${n} seconds`), { value: String(n) })));
    secs.value = String(o.defaultCountdown || 10);
  }
  showShutdownPreview();
}

function shutdownText() {
  const key = $('shutdownPreset').value;
  if (key === 'custom') return $('shutdownCustom').value.trim();
  const p = shutdownPresets.find((x) => x.key === key);
  return p ? p.text : '';
}

function showShutdownPreview() {
  const custom = $('shutdownPreset').value === 'custom';
  $('shutdownCustomField').hidden = !custom;
  const text = shutdownText();
  $('shutdownPreview').textContent = text ? `Players will see: "${text}" then a ${$('shutdownSeconds').value}-second countdown.` : '';
}

// ---------------------------------------------------------------- discord

let discordInfo = null;

async function loadDiscord() {
  if (!can('announce') && !can('discordtools')) return;
  discordInfo = await api('/api/discord');
  $('dInfo').replaceChildren(...[
    ['Server', discordInfo.name],
    ['Members', num(discordInfo.members)],
    ['Text channels', num(discordInfo.channels.length)],
    ['Roles', num(discordInfo.roles)],
    ['Bot', `${discordInfo.botTag}${typeof discordInfo.ping === 'number' ? ` · ${discordInfo.ping} ms` : ''}`],
  ].flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
  fillAnnServers(discordInfo);
  for (const id of annServerInfo ? ['dChannel'] : ['dChannel', 'annChannel']) {
    const sel = $(id);
    const picked = sel.value;
    sel.replaceChildren(...discordInfo.channels.map((c) => {
      const o = el('option', `#${c.name}${c.announcements ? ' (announcements)' : ''}${c.log ? ' (log)' : ''}${c.locked ? ' 🔒' : ''}`);
      o.value = c.id;
      return o;
    }));
    if (picked) sel.value = picked;
  }
  showChannelState();
}

// Announcements: pick which Discord server (main, HR...) to post in.
let annServerInfo = null; // channels of a server picked on the Announcements page, if not the page's own
function channelOptions(info, sel) {
  const picked = sel.value;
  sel.replaceChildren(...info.channels.map((c) => {
    const o = el('option', `#${c.name}${c.announcements ? ' (announcements)' : ''}${c.log ? ' (log)' : ''}${c.locked ? ' 🔒' : ''}`);
    o.value = c.id;
    return o;
  }));
  if (picked && info.channels.some((c) => c.id === picked)) sel.value = picked;
}
function fillAnnServers(info) {
  const list = info.servers || [];
  $('annServerField').hidden = list.length < 2;
  const sel = $('annServer');
  const keep = sel.value || info.serverId;
  sel.replaceChildren(...list.map((s) => {
    const o = el('option', s.main ? `${s.name} (main)` : s.name);
    o.value = s.id;
    return o;
  }));
  sel.value = list.some((s) => s.id === keep) ? keep : info.serverId;
  if (annServerInfo && sel.value !== annServerInfo.serverId) annServerInfo = null;
  if (annServerInfo) channelOptions(annServerInfo, $('annChannel'));
}
async function pickAnnServer() {
  const id = $('annServer').value;
  try {
    if (discordInfo && id === discordInfo.serverId) {
      annServerInfo = null;
      $('annChannel').value = '';
      channelOptions(discordInfo, $('annChannel'));
    } else {
      annServerInfo = await api(`/api/discord?server=${encodeURIComponent(id)}`);
      $('annChannel').value = '';
      channelOptions(annServerInfo, $('annChannel'));
    }
  } catch (err) {
    toast(err.message, false);
  }
}
const annServerName = () => {
  const o = $('annServer').selectedOptions[0];
  return !$('annServerField').hidden && o ? o.textContent.replace(/ \(main\)$/, '') : '';
};

function showChannelState() {
  if (!discordInfo) return;
  const c = discordInfo.channels.find((x) => x.id === $('dChannel').value);
  $('dChannelState').textContent = c ? `${c.locked ? 'Locked' : 'Open'} · slowmode ${c.slowmode ? `${c.slowmode} seconds` : 'off'}` : '';
  if (c) $('dSlow').value = [...$('dSlow').options].some((o) => Number(o.value) === c.slowmode) ? String(c.slowmode) : '0';
}

// ---------------------------------------------------------------- my account

async function loadSessions() {
  const s = await api('/api/mysessions');
  $('mySessions').textContent = `You're logged in on ${s.devices} device${s.devices === 1 ? '' : 's'}${s.others ? ` (${s.others} besides this one)` : ''}.`;
  $('logoutOthers').hidden = !s.others;
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  store.set('theme', theme); // remembered on this device so the login page matches; "My look" (personal.js) saves it to the account
}

// ---------------------------------------------------------------- actions

async function doAction(action, fields, question, button, refresh) {
  if (question && !window.confirm(question)) return null;
  if (button) button.disabled = true;
  try {
    const result = await api('/api/action', { action, ...fields });
    toast(result.message, true);
    if (result.undo && window.FEATURES) window.FEATURES.offerUndo(result.undo);
    if (action === 'dm') $('aDm').value = '';
    await loadOverview();
    if (currentUser && !$('player').hidden) await lookup(currentUser).catch(() => {});
    if (typeof refresh === 'function') await refresh();
    else if (refresh) await loadList();
    else await refreshOpenPage(action);
    return result;
  } catch (err) {
    toast(err.message, false);
    return null;
  } finally {
    if (button) button.disabled = false;
  }
}

/** After an action, reload the lists on the page that's open (and was changed by it). */
async function refreshOpenPage(action) {
  const page = document.querySelector('.page:not([hidden])');
  const name = page ? page.dataset.page : '';
  if (name === 'quiz' && /^quiz/.test(action)) await loadQuiz().catch(() => {});
  if (name === 'sessions' && /session$|slot$|claim$|repeat$/.test(action)) await loadSessionsPage().catch(() => {});
  if (name === 'moderation' && /watch$/.test(action)) await loadWatchlist().catch(() => {});
  if (name === 'activity' && /^loa/.test(action)) await loadStaffActivity().catch(() => {});
  if (name === 'apps' && /^(app|ticket)/.test(action)) await loadApps().catch(() => {});
  if (name === 'addons' && action === 'addonrun') await loadAddons().catch(() => {});
}

// ---------------------------------------------------------------- start

document.addEventListener('DOMContentLoaded', () => {
  setTheme(store.get('theme', 'dark') === 'light' ? 'light' : 'dark');
  drawRecentPlayers();

  $('setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('setupError').textContent = '';
    if ($('setupPass').value !== $('setupConfirm').value) {
      $('setupError').textContent = "The two passwords don't match.";
      return;
    }
    const button = $('setupForm').querySelector('button[type=submit]');
    button.disabled = true;
    try {
      await api('/api/setup', { token: setupToken, username: $('setupName').value.trim(), password: $('setupPass').value, confirm: $('setupConfirm').value });
      $('setupPass').value = '';
      $('setupConfirm').value = '';
      setupToken = null;
      history.replaceState(null, '', '/#overview'); // the link is used up; don't leave it in the address bar
      $('setup').hidden = true;
      loadedOnce.clear();
      await loadOverview();
      toast('Your account is ready. Welcome!', true);
    } catch (err) {
      $('setupError').textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });

  $('setupRecheck').addEventListener('click', async () => {
    $('setupRecheck').disabled = true;
    await showSetup(setupToken);
    $('setupRecheck').disabled = false;
    if (!$('setupVerify').hidden) $('setupError').textContent = "Not verified yet. Finish /verify in Discord, then click Check again.";
  });

  $('inviteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('inviteForm').querySelector('button[type=submit]');
    const preset = $('invitePreset').value;
    button.disabled = true;
    try {
      const r = await api('/api/accounts', { op: 'invite', discord: $('inviteDiscord').value.trim(), preset, perms: preset === 'none' ? [] : PRESETS[preset] || [] });
      toast(r.message, r.delivered);
      $('inviteMsg').textContent = r.delivered ? 'Sent! If they lose the message, you can send them this link instead (it works once):' : r.message;
      $('inviteLink').value = r.link;
      $('inviteResult').hidden = false;
      $('inviteDiscord').value = '';
      await loadAccounts();
    } catch (err) {
      toast(err.message, false);
    } finally {
      button.disabled = false;
    }
  });
  $('inviteCopy').addEventListener('click', () => copy($('inviteLink').value, 'Setup link'));

  // Logging in: password, then (if two-step login is on) the code from their app.
  let loginTicket = null;
  const resetLoginStep = () => {
    loginTicket = null;
    $('codeField').hidden = true;
    $('loginCode').value = '';
    $('username').disabled = false;
    $('password').disabled = false;
    $('loginButton').textContent = 'Log in';
  };
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginError').textContent = '';
    $('loginButton').disabled = true;
    try {
      let r;
      if (loginTicket) {
        r = await api('/api/login/code', { ticket: loginTicket, code: $('loginCode').value.trim() });
      } else {
        r = await api('/api/login', { username: $('username').value.trim(), password: $('password').value });
        if (r.needCode) {
          loginTicket = r.ticket;
          $('codeField').hidden = false;
          $('username').disabled = true;
          $('password').disabled = true;
          $('loginButton').textContent = 'Check code';
          $('loginCode').focus();
          return;
        }
      }
      $('password').value = '';
      resetLoginStep();
      loadedOnce.clear();
      if (r.mustChange) return showMustChange();
      await loadOverview();
      if (r.backupLeft !== null && r.backupLeft !== undefined) toast(`You used a backup code. ${r.backupLeft} left: make new ones in My account.`, r.backupLeft > 2);
    } catch (err) {
      $('loginError').textContent = err.message;
      if (/Log in again|account is locked/.test(err.message)) resetLoginStep();
    } finally {
      $('loginButton').disabled = false;
    }
  });

  $('mustChangeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('mcError').textContent = '';
    if ($('mcPass').value !== $('mcPass2').value) {
      $('mcError').textContent = "The two passwords don't match.";
      return;
    }
    $('mcButton').disabled = true;
    try {
      await api('/api/mypassword', { password: $('mcPass').value });
      $('mcPass').value = '';
      $('mcPass2').value = '';
      $('mustChangeForm').hidden = true;
      $('loginForm').hidden = false;
      loadedOnce.clear();
      await loadOverview();
      toast('Password saved. Welcome! 👋', true);
    } catch (err) {
      $('mcError').textContent = err.message;
    } finally {
      $('mcButton').disabled = false;
    }
  });
  $('mcLogout').addEventListener('click', async () => {
    await api('/api/logout', {}).catch(() => {});
    showLogin();
  });

  // Sidebar
  for (const b of document.querySelectorAll('#nav [data-page]')) b.addEventListener('click', () => showPage(b.dataset.page));
  for (const b of document.querySelectorAll('[data-go]')) {
    b.addEventListener('click', () => {
      showPage(b.dataset.go);
      if (b.dataset.go === 'players') $('lookupInput').focus();
    });
  }
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (chartDays && !$('chart').closest('.page').hidden) drawChart(chartDays); }, 150);
  });
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#setup=')) showSetup(location.hash.slice(7));
    else if (!$('app').hidden) showPage(location.hash.slice(1), { push: false });
  });
  $('menuBtn').addEventListener('click', () => {
    const open = !document.body.classList.contains('nav-open');
    document.body.classList.toggle('nav-open', open);
    $('scrim').hidden = !open;
  });
  $('scrim').addEventListener('click', () => {
    document.body.classList.remove('nav-open');
    $('scrim').hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement && document.activeElement.tagName);
    if (e.key === '/' && !typing && !$('app').hidden) {
      e.preventDefault();
      $('globalInput').focus();
    }
    if (e.key === 'Escape') {
      document.body.classList.remove('nav-open');
      $('scrim').hidden = true;
    }
  });
  $('globalSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('globalInput').value.trim();
    if (!q) return;
    $('globalInput').value = '';
    $('globalInput').blur();
    openPlayer(q);
  });

  $('myPassForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/mypassword', { current: $('myCurrent').value, password: $('myNew').value });
      $('myCurrent').value = '';
      $('myNew').value = '';
      toast(r.message, true);
      await loadSessions();
    } catch (err) {
      toast(err.message, false);
    }
  });

  $('serverSelect').addEventListener('change', () => setPickedServer($('serverSelect').value));
  $('serverSwap').addEventListener('click', swapServer);
  $('serverSettingsReset').addEventListener('click', async () => {
    if (!confirm('Go back to the roles and channels in settings.txt for this server?')) return;
    try {
      const r = await api('/api/servers', { op: 'resetmain', id: addonInfo.server.id });
      toast(r.message, true);
      await loadAddons();
    } catch (err) {
      toast(err.message, false);
    }
  });
  $('serverSettingsSave').addEventListener('click', async () => {
    const btn = $('serverSettingsSave');
    const settings = Object.fromEntries([...$('serverSettingsForm').querySelectorAll('[data-key]')].map((w) => [w.dataset.key, addonValue(w)]));
    btn.disabled = true;
    try {
      const r = await api('/api/servers', { op: 'settings', id: addonInfo.server.id, settings });
      toast(r.message, true);
      await loadAddons();
    } catch (err) {
      toast(err.message, false);
    } finally {
      btn.disabled = false;
    }
  });

  const robloxStep = async (body, button) => {
    if (button) button.disabled = true;
    try {
      const r = await api('/api/myroblox', body);
      if (body.step === 'start') {
        $('proofName').textContent = r.name;
        $('proofCode').textContent = r.code;
        $('myRobloxProof').hidden = false;
        $('myRobloxForm').hidden = true;
        return;
      }
      $('myRobloxProof').hidden = true;
      $('myRoblox').value = '';
      toast(r.message, true);
      await loadOverview();
    } catch (err) {
      toast(err.message, false);
    } finally {
      if (button) button.disabled = false;
    }
  };
  $('myRobloxForm').addEventListener('submit', (e) => {
    e.preventDefault();
    robloxStep({ step: 'start', username: $('myRoblox').value.trim() }, e.submitter);
  });
  $('myRobloxDiscord').addEventListener('click', () => robloxStep({ step: 'discord' }, $('myRobloxDiscord')));
  $('proofCheck').addEventListener('click', () => robloxStep({ step: 'check' }, $('proofCheck')));
  $('proofCancel').addEventListener('click', () => { $('myRobloxProof').hidden = true; drawMyRoblox(); });
  $('proofCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('proofCode').textContent);
      toast('Code copied.', true);
    } catch {
      toast('Press and hold the code to copy it.', false);
    }
  });
  $('myRobloxClear').addEventListener('click', () => {
    if (confirm('Remove your Roblox account from the dashboard? You can link it again later.')) robloxStep({ step: 'clear' }, $('myRobloxClear'));
  });

  $('addAccountForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await accountOp({ op: 'add', name: $('newName').value.trim(), password: $('newPass').value, require2fa: $('newRequire2fa').checked, viewOnly: $('newViewOnly').checked, perms: $('newPreset').value === 'none' ? [] : PRESETS[$('newPreset').value] || [] });
    if (ok) {
      $('newName').value = '';
      $('newPass').value = '';
    }
  });

  $('logout').addEventListener('click', async () => {
    await api('/api/logout', {}).catch(() => {});
    loadedOnce.clear();
    showLogin();
  });
  $('refresh').addEventListener('click', async () => {
    try {
      await loadOverview();
      const page = document.querySelector('.page:not([hidden])');
      if (page && page.dataset.page !== 'overview') await onFirstVisit(page.dataset.page);
      toast('Up to date.', true);
    } catch (err) {
      toast(err.message, false);
    }
  });
  $('autoRefresh').checked = store.get('autoRefresh', false) === true;
  const setAuto = () => {
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = $('autoRefresh').checked ? setInterval(() => { if (!$('app').hidden && !document.hidden) loadOverview().catch(() => {}); }, 60_000) : null;
    store.set('autoRefresh', $('autoRefresh').checked);
  };
  $('autoRefresh').addEventListener('change', setAuto);
  setAuto();

  // Players
  $('lookupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await lookup($('lookupInput').value.trim());
    } catch (err) {
      toast(err.message, false);
    }
  });
  $('copyId').addEventListener('click', () => currentUserId && copy(String(currentUserId), 'User ID'));
  $('copyLink').addEventListener('click', () => currentUserId && copy(`https://www.roblox.com/users/${currentUserId}/profile`, 'Profile link'));

  for (const button of document.querySelectorAll('#player [data-action]')) {
    button.type = 'button';
    button.addEventListener('click', () => {
      if (!currentUser) return toast('Look up a player first.', false);
      const question = button.dataset.confirm ? `${button.dataset.confirm}\n\n@${currentUser}` : null;
      doAction(button.dataset.action, {
        user: currentUser,
        reason: $('aReason').value,
        message: $('aMessage').value,
        hours: Number($('aHours').value),
        roleId: $('aRank').value,
        tempHours: Number($('aTempHours').value),
        dmText: $('aDm').value,
        dmTitle: $('aDmTitle').value,
      }, question, button);
    });
  }

  // Announcements
  const count = () => {
    const n = $('annText').value.length;
    $('annCount').textContent = `${n.toLocaleString('en-GB')} characters${n > 200 ? ' · too long for the game' : ''}${n > 255 ? ' and the group shout' : ''}`;
  };
  $('annText').addEventListener('input', count);
  const announce = (id, action, extra) => {
    const button = $(id);
    button.type = 'button';
    button.addEventListener('click', () => {
      const discord = action === 'discordannounce' || action === 'discordpost';
      const where = discord ? annServerName() : '';
      const ask = where ? button.dataset.confirm.replace('?', ` (${where})?`) : button.dataset.confirm;
      return doAction(action, { message: $('annText').value, title: $('annTitle').value, ...(discord && $('annServer').value ? { serverId: $('annServer').value } : {}), ...(extra ? extra() : {}) }, ask, button);
    });
  };
  $('annServer').addEventListener('change', pickAnnServer);
  announce('annGame', 'gameannounce', () => ({ universeId: $('annGameTarget').value }));
  announce('annShout', 'shout');
  announce('annDiscord', 'discordannounce');
  announce('annPost', 'discordpost', () => ({ channelId: $('annChannel').value }));

  // Games
  for (const id of ['hostType', 'hostStarts']) $(id).addEventListener('change', () => (hostInfo ? fillHostOptions(hostInfo) : null));
  for (const id of ['hostName', 'hostNote']) $(id).addEventListener('input', showHostPreview);
  $('hostGo').addEventListener('click', async () => {
    const label = $('hostType').selectedOptions[0] ? $('hostType').selectedOptions[0].textContent.toLowerCase() : 'session';
    const r = await doAction('hostsession', { type: $('hostType').value, startsIn: Number($('hostStarts').value), host: $('hostName').value.trim(), note: $('hostNote').value.trim() }, `Announce that ${hostNameShown()} is hosting a ${label}?`, $('hostGo'));
    if (r) $('hostNote').value = '';
    showHostPreview();
  });
  // Conclude, and book slots
  for (const [id, type, label] of [['concludeShift', 'shift', 'shift'], ['concludeTraining', 'training', 'training session']]) {
    $(id).addEventListener('click', async () => {
      const r = await doAction('endsession', { type, host: $('endHost').value.trim(), note: $('endNote').value.trim() }, `Conclude the ${label}? Everyone in the game and the announcements channel is told it has finished.`, $(id), loadSessionsPage);
      if (r) $('endNote').value = '';
    });
  }
  for (const id of ['bookType', 'bookNotice', 'bookAt', 'bookRepeat', 'bookOpen', 'bookHelpers']) $(id).addEventListener('change', showBookPreview);
  for (const id of ['bookHost', 'bookAt']) $(id).addEventListener('input', showBookPreview);
  $('bookAddTime').addEventListener('click', addBookTime);
  $('liveRefresh').addEventListener('click', async () => {
    $('liveRefresh').disabled = true;
    try {
      await loadLive(true);
    } catch (err) {
      toast(err.message, false);
    } finally {
      $('liveRefresh').disabled = false;
    }
  });
  $('liveFilter').addEventListener('input', drawLive);
  $('actFilter').addEventListener('input', drawStaffActivity);
  $('appFilter').addEventListener('change', drawApps);
  setInterval(() => {
    const page = document.querySelector('.page:not([hidden])');
    if (page && page.dataset.page === 'game' && !$('app').hidden && !document.hidden) loadLive().catch(() => {});
  }, 30_000);
  $('bookedFilter').addEventListener('change', showBooked);
  $('bookGo').addEventListener('click', async () => {
    const times = bookTimes();
    if (!times.length) return toast('Pick a date and time.', false);
    const r = await doAction('schedulesession', { type: $('bookType').value, times, notice: Number($('bookNotice').value), open: $('bookOpen').checked, host: $('bookHost').value.trim(), helperSpots: Number($('bookHelpers').value), note: $('bookNote').value.trim(), repeat: $('bookRepeat').value }, null, $('bookGo'), loadSessionsPage);
    if (r) {
      $('bookNote').value = '';
      $('bookRepeat').value = '';
      for (const row of [...document.querySelectorAll('#bookTimes .time-row')].slice(1)) row.remove();
      showBookPreview();
    }
  });

  // Saved announcement messages
  $('tplPick').addEventListener('change', () => {
    const t = templates.find((x) => x.id === $('tplPick').value);
    $('tplDelete').hidden = !t || !can('announce');
    if (!t) return;
    $('annText').value = t.text;
    $('annTitle').value = t.title || '';
    $('annText').dispatchEvent(new Event('input'));
  });
  $('tplSave').addEventListener('click', async () => {
    if (!$('annText').value.trim()) return toast('Type the message you want to save first.', false);
    const current = templates.find((x) => x.id === $('tplPick').value);
    const name = window.prompt('Name for this saved message (e.g. Cafe open):', current ? current.name : '');
    if (!name || !name.trim()) return;
    await doAction('savetemplate', { name: name.trim(), title: $('annTitle').value, message: $('annText').value }, null, $('tplSave'));
  });
  $('tplDelete').addEventListener('click', async () => {
    const t = templates.find((x) => x.id === $('tplPick').value);
    if (!t) return;
    const r = await doAction('deletetemplate', { id: t.id }, `Delete the saved message "${t.name}"?`, $('tplDelete'));
    if (r) {
      $('tplPick').value = '';
      $('tplDelete').hidden = true;
    }
  });

  // Watchlist
  $('watchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = $('watchUser').value.trim();
    if (!user) return toast('Type a Roblox username.', false);
    const r = await doAction('watch', { user, reason: $('watchReason').value }, null, $('watchForm').querySelector('button'), loadWatchlist);
    if (r) {
      $('watchUser').value = '';
      $('watchReason').value = '';
    }
  });

  // Quiz Centre
  $('qBlForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = $('qBlUser').value.trim();
    if (!user) return toast('Type a Roblox username.', false);
    const r = await doAction('quizblacklist', { user, reason: $('qBlReason').value }, `Stop @${user} taking the Trainee quiz?`, $('qBlForm').querySelector('button'), loadQuiz);
    if (r) {
      $('qBlUser').value = '';
      $('qBlReason').value = '';
    }
  });
  $('qResync').addEventListener('click', () => doAction('quizresync', {}, null, $('qResync'), loadQuiz));
  $('qClearRanked').addEventListener('click', () => doAction('quizclearranked', {}, null, $('qClearRanked'), loadQuiz));
  $('qLookupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('qLookupForm').querySelector('button');
    b.disabled = true;
    try {
      await checkQuizPlayer($('qLookupInput').value.trim());
    } catch (err) {
      toast(err.message, false);
    } finally {
      b.disabled = false;
    }
  });
  $('qRetake').addEventListener('click', () => quizPlayer && doAction('quizretake', { user: String(quizPlayer.user.id), reason: '' }, `Let @${quizPlayer.user.name} retake the quiz now?`, $('qRetake'), loadQuiz));
  $('qBlToggle').addEventListener('click', () => {
    if (!quizPlayer) return;
    const on = Boolean(quizPlayer.quiz.blacklisted);
    doAction(on ? 'quizunblacklist' : 'quizblacklist', { user: String(quizPlayer.user.id), reason: '' }, on ? `Let @${quizPlayer.user.name} take the quiz again?` : `Stop @${quizPlayer.user.name} taking the Trainee quiz?`, $('qBlToggle'), loadQuiz);
  });
  $('qOpenPlayer').addEventListener('click', () => quizPlayer && openPlayer(String(quizPlayer.user.id)));

  for (const id of ['shutdownPreset', 'shutdownSeconds']) $(id).addEventListener('change', showShutdownPreview);
  $('shutdownCustom').addEventListener('input', showShutdownPreview);
  $('shutdown').addEventListener('click', () => {
    const text = shutdownText();
    if (!text) return toast('Write a message for players first.', false);
    const game = $('shutdownGame').selectedOptions[0];
    const question = `Restart ${game ? game.textContent.toLowerCase() : 'the game servers'}?\n\nPlayers will see:\n"${text}"\n\nThen after ${$('shutdownSeconds').value} seconds everyone is removed and can rejoin fresh servers.`;
    doAction('gameshutdown', { universeId: $('shutdownGame').value, preset: $('shutdownPreset').value, customText: $('shutdownCustom').value, seconds: Number($('shutdownSeconds').value) }, question, $('shutdown'));
  });
  loader('gameBansLoad', async () => {
    const f = $('gameBanFilter').value.trim().toLowerCase();
    await showList('gamebans', $('gameBansList'), { refresh: () => $('gameBansLoad').click(), filter: f ? (r) => `${r.name} ${r.text}`.toLowerCase().includes(f) : null });
  });

  // Group
  loader('joinLoad', () => showList('joinrequests', $('joinList'), { refresh: () => $('joinLoad').click(), noteEl: $('joinNote') }));
  for (const [id, action] of [['joinAcceptAll', 'acceptalljoin'], ['joinDeclineAll', 'declinealljoin']]) {
    $(id).type = 'button';
    $(id).addEventListener('click', () => doAction(action, {}, $(id).dataset.confirm, $(id), () => $('joinLoad').click()));
  }
  const BULK = {
    setrank: { label: 'Reason (goes in the log)', ask: (n) => `Set ${n} to ${($('bulkRank').selectedOptions[0] || {}).textContent || 'this rank'}?` },
    strike: { label: 'Reason for the strike', ask: (n) => `Give ${n} a strike?`, need: true },
    note: { label: 'The note', ask: (n) => `Add this note to ${n}?`, need: true },
    dm: { label: 'The message (uses your DM title from the Players page)', ask: (n) => `DM ${n} on Discord? (Only people who used /verify get it.)`, need: true },
    gamekick: { label: 'Message they see when kicked', ask: (n) => `Kick ${n} from the game?` },
    groupkick: { label: 'Reason (goes in the log)', ask: (n) => `Remove ${n} from the Roblox group? This can't be undone.` },
  };
  const bulkUi = () => {
    const w = $('bulkWhat').value;
    $('bulkRankBox').hidden = w !== 'setrank';
    $('bulkReasonLabel').textContent = BULK[w].label;
  };
  $('bulkWhat').addEventListener('change', bulkUi);
  bulkUi();
  $('bulkGo').addEventListener('click', async () => {
    const names = [...new Set($('bulkUsers').value.split(/[\s,;]+/).map((x) => x.replace(/^@/, '')).filter(Boolean))];
    if (!names.length) return toast('Type at least one username.', false);
    if (names.length > 25) return toast('Up to 25 players at a time.', false);
    const w = $('bulkWhat').value;
    const text = $('bulkReason').value.trim();
    if (BULK[w].need && !text) return toast(`Fill in: ${BULK[w].label.replace(/ \(.*\)$/, '')}.`, false);
    const who = `${names.length} player${names.length === 1 ? '' : 's'}`;
    if (w === 'setrank') {
      const r = await doAction('bulkrank', { users: names.join('\n'), roleId: $('bulkRank').value, reason: text }, BULK.setrank.ask(who), $('bulkGo'));
      $('bulkResult').textContent = r ? r.message : '';
      return undefined;
    }
    if (!window.confirm(BULK[w].ask(who))) return undefined;
    $('bulkGo').disabled = true;
    $('bulkProgress').hidden = false;
    $('bulkBar').max = names.length;
    $('bulkResults').replaceChildren();
    let ok = 0;
    for (const [i, n] of names.entries()) {
      $('bulkBar').value = i;
      $('bulkCount').textContent = `${i + 1} of ${names.length}…`;
      const fields = { action: w, user: n, reason: text };
      if (w === 'dm') Object.assign(fields, { dmText: text, dmTitle: $('aDmTitle').value });
      if (w === 'note') fields.note = text;
      if (w === 'gamekick') fields.message = text;
      try {
        const r = await api('/api/action', fields);
        ok += 1;
        $('bulkResults').append(el('li', `✅ ${n}: ${r.message}`));
      } catch (err) {
        $('bulkResults').append(el('li', `❌ ${n}: ${err.message}`, 'bad'));
      }
    }
    $('bulkBar').value = names.length;
    $('bulkCount').textContent = `Done: ${ok} of ${names.length} worked.`;
    $('bulkGo').disabled = false;
    toast(`Bulk action done: ${ok} of ${names.length} worked.`, ok === names.length);
    return undefined;
  });
  loader('gBansLoad', () => showList('groupbans', $('gBansList'), { refresh: () => $('gBansLoad').click() }));
  loader('auditLoad', async () => {
    const t = $('auditType').value;
    await showList('auditlog', $('auditList'), { query: t ? `&actionType=${encodeURIComponent(t)}` : '' });
  });

  // Moderation
  $('histForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await showList('history', $('histList'), { query: `&q=${encodeURIComponent($('histQ').value.trim())}&by=${encodeURIComponent($('histBy').value.trim())}` });
      $('histNote').textContent = `${num(data.total)} result${data.total === 1 ? '' : 's'}${data.more ? ', showing the newest 100' : ''}.`;
    } catch (err) {
      toast(err.message, false);
    }
  });
  loader('tempLoad', () => showList('tempbans', $('tempList'), { refresh: () => $('tempLoad').click() }));
  loader('strikeLoad', () => showList('strikes', $('strikeBoard'), { refresh: () => $('strikeLoad').click() }));
  loader('warnLoad', () => showList('warnings', $('warnList')));

  // Discord
  $('dChannel').addEventListener('change', showChannelState);
  for (const [id, action] of [['dLock', 'lockchannel'], ['dUnlock', 'unlockchannel']]) {
    $(id).addEventListener('click', () => doAction(action, { channelId: $('dChannel').value, reason: '' }, $(id).dataset.confirm, $(id), loadDiscord));
  }
  $('dSlowGo').addEventListener('click', () => doAction('slowmode', { channelId: $('dChannel').value, seconds: Number($('dSlow').value) }, null, $('dSlowGo'), loadDiscord));
  loader('linkLoad', () => showList('links', $('linkList'), { refresh: () => $('linkLoad').click() }));

  // In-game moderators
  $('modAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('modAddInput').value.trim();
    if (!name) return;
    doAction('addmod', { user: name }, `Make @${name} a moderator in all your games?`, null).then((r) => { if (r) $('modAddInput').value = ''; });
  });
  $('resync').addEventListener('click', () => doAction('resyncmods', {}, null, $('resync')));

  // Cafe points
  loader('pointsLoad', () => showList('points', $('pointsList'), { noteEl: $('pointsNote') }));
  loader('claimsLoad', () => showList('claims', $('claimsList')));

  // Lists & records
  $('listType').addEventListener('change', () => {
    $('listRank').hidden = $('listType').value !== 'rank';
    $('listRows').replaceChildren();
    $('listNote').textContent = '';
  });
  $('listLoad').addEventListener('click', loadList);

  // Staff and my account
  loader('activityLoad', loadActivity);
  wireAdminLog();
  wireOwnerTools();
  wirePhone();
  wireDmTitle();
  wireIconBox();
  $('activityWho').addEventListener('change', () => loadActivity().catch((err) => toast(err.message, false)));
  $('logoutOthers').addEventListener('click', async () => {
    try {
      const r = await api('/api/logoutothers', {});
      toast(r.message, true);
      await loadSessions();
    } catch (err) {
      toast(err.message, false);
    }
  });

  loadBranding();
  if (location.hash.startsWith('#setup=')) showSetup(location.hash.slice(7));
  else loadOverview().catch(() => { if ($('mustChangeForm').hidden) showLogin(); });
});
