'use strict';

/*
 * v36 dashboard extras. Only changes the dashboard (nothing in Discord):
 * my look (theme, colour, size, compact, menu, home cards, phone bar, auto-lock),
 * notification bell, quick jump (Ctrl+K), team notice, saved filters, saved replies,
 * team to-do, calendar, trends, full player profile, help guide, export everything.
 * Uses the helpers in app.js ($, el, api, toast, showPage, when, can, me, lastInput).
 */

(() => {
  let prefs = null;
  let startedFor = null; // account name this was set up for
  let bellTimer = null;
  let lockTimer = null;
  let replies = [];
  let calMonth = null; // 'YYYY-MM'
  let helpText = null;
  let pictures = new Map(); // lowercase account name -> picture URL (or null)
  let currentPlayer = null; // { id, name } on the Players page
  let notesTimer = null;

  const post = (path, body) => api(path, body);
  const savePrefs = async (change) => {
    const r = await post('/api/prefs', { op: 'set', prefs: change });
    prefs = r.prefs;
    applyPrefs();
    return prefs;
  };
  const navButtons = () => [...document.querySelectorAll('#nav button[data-page]')];
  const pageLabel = (b) => [...b.childNodes].filter((n) => !(n.classList && n.classList.contains('ico'))).map((n) => n.textContent).join('').trim();
  const pageIcon = (b) => (b.querySelector('.ico') ? b.querySelector('.ico').textContent : '•');

  // ---------------------------------------------------------- my look

  const defaultNav = [];
  function rememberDefaults() {
    if (defaultNav.length) return;
    for (const node of [...document.querySelector('#nav').children]) defaultNav.push(node);
    const grid = document.querySelector('.page[data-page="overview"] .grid');
    if (grid) grid.dataset.defaultOrder = [...grid.querySelectorAll('[data-card]')].map((c) => c.dataset.card).join(',');
  }

  const systemLight = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : { matches: false, addEventListener() {} };

  function applyPrefs() {
    if (!prefs) return;
    // theme
    const theme = prefs.theme === 'system' ? (systemLight.matches ? 'light' : 'dark') : prefs.theme;
    setTheme(theme === 'light' ? 'light' : 'dark');
    // accent colour (buttons, links, highlights)
    if (prefs.accent) document.documentElement.style.setProperty('--blue', prefs.accent);
    else document.documentElement.style.removeProperty('--blue');
    // text size and compact
    document.body.style.zoom = prefs.size === 's' ? '0.9' : prefs.size === 'l' ? '1.12' : '';
    document.body.classList.toggle('compact', Boolean(prefs.compact));
    document.documentElement.classList.toggle('contrast', Boolean(prefs.contrast));
    document.documentElement.classList.toggle('easy-font', Boolean(prefs.easyFont));
    document.documentElement.classList.toggle('less-motion', Boolean(prefs.reduceMotion));
    // menu: pinned at the top, then the normal menu (or my own order), hidden ones hidden
    const nav = document.querySelector('#nav');
    rememberDefaults();
    nav.replaceChildren(...defaultNav);
    const byPage = new Map(navButtons().map((b) => [b.dataset.page, b]));
    if (prefs.navOrder && prefs.navOrder.length) {
      const order = [...prefs.navOrder, ...navButtons().map((b) => b.dataset.page).filter((p) => !prefs.navOrder.includes(p))];
      let menuHead = document.getElementById('navMenuHead');
      if (!menuHead) {
        menuHead = el('p', 'Menu', 'nav-group');
        menuHead.id = 'navMenuHead';
      }
      nav.replaceChildren(menuHead, ...order.map((p) => byPage.get(p)).filter(Boolean));
    }
    const pinned = (prefs.navPinned || []).map((p) => byPage.get(p)).filter(Boolean);
    let pinHead = document.getElementById('navPinnedHead');
    if (pinned.length) {
      if (!pinHead) {
        pinHead = el('p', 'Pinned', 'nav-group');
        pinHead.id = 'navPinnedHead';
      }
      nav.prepend(pinHead, ...pinned);
    }
    for (const b of navButtons()) b.classList.toggle('user-hidden', (prefs.navHidden || []).includes(b.dataset.page));
    // headings with nothing visible under them
    for (const head of nav.querySelectorAll('.nav-group')) {
      let any = false;
      for (let n = head.nextElementSibling; n && !n.classList.contains('nav-group'); n = n.nextElementSibling) if (!n.hidden && !n.classList.contains('user-hidden')) any = true;
      head.classList.toggle('user-hidden', !any);
    }
    if (window.WELCOME) window.WELCOME.applyMenu(); // v48: the short menu an admin picked
    // home cards
    const page = document.querySelector('.page[data-page="overview"]');
    for (const card of page.querySelectorAll('[data-card]')) card.classList.toggle('user-hidden', (prefs.homeHidden || []).includes(card.dataset.card));
    const grid = page.querySelector('.grid');
    if (grid) {
      const def = (grid.dataset.defaultOrder || '').split(',').filter(Boolean);
      const order = prefs.homeOrder && prefs.homeOrder.length ? [...prefs.homeOrder, ...def.filter((c) => !prefs.homeOrder.includes(c))] : def;
      for (const id of order) {
        const c = grid.querySelector(`[data-card="${id}"]`);
        if (c) grid.append(c);
      }
    }
    // phone bottom bar
    const tabs = [...document.querySelectorAll('#tabbar [data-go]')].filter((b) => b.dataset.go !== 'menu');
    if (!tabs[0].dataset.defaultGo) for (const t of tabs) { t.dataset.defaultGo = t.dataset.go; t.dataset.defaultHtml = t.innerHTML; }
    tabs.forEach((t, i) => {
      const want = prefs.tabs && prefs.tabs[i] && byPage.get(prefs.tabs[i]);
      if (want) {
        t.dataset.go = want.dataset.page;
        t.replaceChildren(el('span', pageIcon(want)), document.createTextNode(shortName(pageLabel(want))));
        t.firstChild.setAttribute('aria-hidden', 'true');
      } else {
        t.dataset.go = t.dataset.defaultGo;
        t.innerHTML = t.dataset.defaultHtml;
      }
    });
    if (typeof syncTabbar === 'function') syncTabbar();
    // auto-lock timer
    if (lockTimer) clearInterval(lockTimer);
    lockTimer = null;
    if (prefs.autoLock > 0) {
      lockTimer = setInterval(() => {
        if ($('app').hidden) return;
        if (Date.now() - lastInput > prefs.autoLock * 60_000) api('/api/prefs').catch(() => {}); // the server logs out and the login page shows
      }, 20_000);
    }
  }
  const shortName = (name) => name.replace(/^(\S+).*$/, (m, first) => (name.length > 10 ? first : name)).slice(0, 12);
  systemLight.addEventListener && systemLight.addEventListener('change', () => applyPrefs());

  function drawLook() {
    if (!prefs) return;
    $('lookTheme').value = prefs.theme;
    $('lookAccent').value = prefs.accent || '#3d8bd9';
    $('lookSize').value = prefs.size;
    $('lookLock').value = String(prefs.autoLock || 0);
    if (![...$('lookLock').options].some((o) => o.value === String(prefs.autoLock || 0))) $('lookLock').append(Object.assign(el('option', `${prefs.autoLock} minutes`), { value: String(prefs.autoLock) }));
    $('lookCompact').checked = Boolean(prefs.compact);
    $('lookContrast').checked = Boolean(prefs.contrast);
    $('lookEasyFont').checked = Boolean(prefs.easyFont);
    $('lookMotion').checked = Boolean(prefs.reduceMotion);
    drawPicture().catch(() => {});
    // menu editor: every page this account can open, in their current order
    const allowed = navButtons().filter((b) => !b.hidden && b.dataset.page !== 'account');
    const order = allowed.map((b) => b.dataset.page);
    $('lookNav').replaceChildren(...allowed.map((b, i) => {
      const p = b.dataset.page;
      const hidden = (prefs.navHidden || []).includes(p);
      const pinned = (prefs.navPinned || []).includes(p);
      const row = el('li');
      row.classList.toggle('off', hidden);
      const name = el('span', pageLabel(b), 'name');
      const btn = (text, label, on, fn, disabled = false) => {
        const x = el('button', text);
        x.type = 'button';
        x.setAttribute('aria-label', `${label}: ${pageLabel(b)}`);
        x.classList.toggle('on', on);
        x.disabled = disabled;
        x.addEventListener('click', fn);
        return x;
      };
      row.append(name,
        btn('⭐', 'Pin', pinned, () => savePrefs({ navPinned: pinned ? prefs.navPinned.filter((x) => x !== p) : [...(prefs.navPinned || []), p] }).then(drawLook).catch(fail), !pinned && (prefs.navPinned || []).length >= 8),
        btn('👁', hidden ? 'Show' : 'Hide', !hidden, () => savePrefs({ navHidden: hidden ? prefs.navHidden.filter((x) => x !== p) : [...(prefs.navHidden || []), p] }).then(drawLook).catch(fail), p === 'overview'),
        btn('↑', 'Move up', false, () => move(order, i, -1), i === 0),
        btn('↓', 'Move down', false, () => move(order, i, 1), i === allowed.length - 1));
      return row;
    }));
    // home cards
    const cards = [...document.querySelectorAll('.page[data-page="overview"] [data-card]')].filter((c) => !c.hidden || c.id === 'attentionCard');
    const cardName = (c) => (c.dataset.card === 'numbers' ? 'Numbers' : c.dataset.card === 'attention' ? 'Needs attention' : (c.querySelector('h3') || {}).textContent || c.dataset.card);
    const movable = cards.filter((c) => c.closest('.grid'));
    const homeOrder = movable.map((c) => c.dataset.card);
    $('lookHome').replaceChildren(...cards.map((c) => {
      const id = c.dataset.card;
      const off = (prefs.homeHidden || []).includes(id);
      const row = el('li');
      row.classList.toggle('off', off);
      row.append(el('span', cardName(c), 'name'));
      const vis = el('button', '👁');
      vis.type = 'button';
      vis.setAttribute('aria-label', `${off ? 'Show' : 'Hide'}: ${cardName(c)}`);
      vis.classList.toggle('on', !off);
      vis.addEventListener('click', () => savePrefs({ homeHidden: off ? prefs.homeHidden.filter((x) => x !== id) : [...(prefs.homeHidden || []), id] }).then(drawLook).catch(fail));
      row.append(vis);
      const i = homeOrder.indexOf(id);
      if (i >= 0) {
        for (const [t, d, label] of [['↑', -1, 'Move up'], ['↓', 1, 'Move down']]) {
          const b = el('button', t);
          b.type = 'button';
          b.setAttribute('aria-label', `${label}: ${cardName(c)}`);
          b.disabled = (d < 0 && i === 0) || (d > 0 && i === homeOrder.length - 1);
          b.addEventListener('click', () => {
            const o = [...homeOrder];
            [o[i], o[i + d]] = [o[i + d], o[i]];
            savePrefs({ homeOrder: o }).then(drawLook).catch(fail);
          });
          row.append(b);
        }
      }
      return row;
    }));
    // phone bottom bar: 4 picks
    const tabs = [...document.querySelectorAll('#tabbar [data-go]')].filter((b) => b.dataset.go !== 'menu');
    $('lookTabs').replaceChildren(...tabs.map((t, i) => {
      const lab = el('label', `Button ${i + 1}`, 'field');
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `Phone bottom bar button ${i + 1}`);
      for (const b of allowed) sel.append(Object.assign(el('option', pageLabel(b)), { value: b.dataset.page }));
      sel.value = t.dataset.go;
      sel.addEventListener('change', () => {
        const now = tabs.map((x) => x.dataset.go);
        now[i] = sel.value;
        savePrefs({ tabs: now }).then(drawLook).catch(fail);
      });
      lab.append(sel);
      return lab;
    }));
  }
  function move(order, i, d) {
    const o = [...order];
    [o[i], o[i + d]] = [o[i + d], o[i]];
    savePrefs({ navOrder: o }).then(drawLook).catch(fail);
  }
  const fail = (err) => toast(err.message, false);

  function wireLook() {
    $('lookTheme').addEventListener('change', () => savePrefs({ theme: $('lookTheme').value }).catch(fail));
    $('lookAccent').addEventListener('change', () => savePrefs({ accent: $('lookAccent').value }).catch(fail));
    $('lookAccentReset').addEventListener('click', () => savePrefs({ accent: '' }).then(drawLook).catch(fail));
    $('lookSize').addEventListener('change', () => savePrefs({ size: $('lookSize').value }).catch(fail));
    $('lookLock').addEventListener('change', () => savePrefs({ autoLock: Number($('lookLock').value) }).then(() => toast(Number($('lookLock').value) ? `The dashboard now locks after ${$('lookLock').selectedOptions[0].textContent} unused.` : 'Auto-lock is off (the team setting still applies).', true)).catch(fail));
    $('lookCompact').addEventListener('change', () => savePrefs({ compact: $('lookCompact').checked }).catch(fail));
    $('lookContrast').addEventListener('change', () => savePrefs({ contrast: $('lookContrast').checked }).catch(fail));
    $('lookEasyFont').addEventListener('change', () => savePrefs({ easyFont: $('lookEasyFont').checked }).catch(fail));
    $('lookMotion').addEventListener('change', () => savePrefs({ reduceMotion: $('lookMotion').checked }).catch(fail));
    for (const b of document.querySelectorAll('[data-pic]')) {
      b.addEventListener('click', async () => {
        const want = b.dataset.pic;
        if (want === 'upload' && !myInfo.hasUpload) return $('picFile').click();
        try {
          const r = await post('/api/me', { op: 'avatar', avatar: want });
          toast(r.message, true);
          await refreshMe();
        } catch (err) {
          fail(err);
        }
        return undefined;
      });
    }
    $('picFile').addEventListener('change', async () => {
      const file = $('picFile').files[0];
      $('picFile').value = '';
      if (!file) return;
      try {
        const blob = await shrinkPicture(file);
        const res = await fetch('/api/myavatar', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Dashboard': '1' }, body: blob });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'That picture could not be saved.');
        toast(data.message, true);
        await refreshMe();
      } catch (err) {
        fail(err);
      }
    });
    $('lookReset').addEventListener('click', async () => {
      if (!confirm('Put your dashboard back to the normal look?')) return;
      try {
        const r = await post('/api/prefs', { op: 'reset' });
        prefs = r.prefs;
        applyPrefs();
        drawLook();
        toast(r.message, true);
      } catch (err) {
        fail(err);
      }
    });
  }

  // ---------------------------------------------------------- pictures, status, team (v37)

  let myInfo = { hasUpload: false, avatar: 'none' };

  /** A round picture (or their first letter) for an account name. */
  function avatar(name, size = '') {
    const box = el('span', '', `avatar${size ? ` ${size}` : ''}`);
    box.setAttribute('aria-hidden', 'true');
    const url = pictures.get(String(name || '').toLowerCase());
    if (url) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = url;
      img.onerror = () => { img.remove(); box.textContent = String(name || '?').charAt(0).toUpperCase(); };
      box.append(img);
    } else {
      box.textContent = String(name || '?').charAt(0).toUpperCase();
    }
    return box;
  }

  async function loadTeamMap() {
    const r = await api('/api/team');
    pictures = new Map(r.team.map((t) => [t.name.toLowerCase(), t.picture]));
    return r.team;
  }

  /** Makes any picture smaller (256 x 256) before uploading. This also removes hidden photo details like location. */
  function shrinkPicture(file) {
    return new Promise((resolve, reject) => {
      if (file.size > 25 * 1024 * 1024) return reject(new Error('That picture is too big.'));
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const size = 256;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        const x = (img.naturalWidth - s) / 2;
        const y = (img.naturalHeight - s) / 2;
        const g = c.getContext('2d');
        g.drawImage(img, x, y, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("That picture couldn't be read. Try a PNG or JPG."))), 'image/jpeg', 0.88);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That picture couldn't be read. Try a PNG or JPG.")); };
      img.src = url;
      return undefined;
    });
  }

  async function refreshMe() {
    myInfo = await api('/api/me');
    if (me) pictures.set(me.name.toLowerCase(), myInfo.picture);
    $('meAvatar').replaceWith(Object.assign(avatar(me.name), { id: 'meAvatar' }));
    $('meStatus').value = myInfo.status || '';
    await drawPicture();
    return myInfo;
  }

  async function drawPicture() {
    if (!me) return;
    const prev = $('picPreview');
    const fresh = avatar(me.name, 'big');
    fresh.id = 'picPreview';
    prev.replaceWith(fresh);
    for (const b of document.querySelectorAll('[data-pic]')) b.classList.toggle('active', b.dataset.pic === myInfo.avatar);
    document.querySelector('[data-pic="roblox"]').disabled = !myInfo.robloxLinked;
    const input = $('picFile');
    $('picUploadLabel').replaceChildren(document.createTextNode(myInfo.hasUpload ? 'Choose a different picture…' : 'Choose a picture…'), input);
    $('picNote').textContent = myInfo.robloxLinked ? 'Everyone with a dashboard account sees your picture.' : 'To use your Roblox picture, link your Roblox account first (Your account, on this page).';
  }

  async function loadTeam() {
    const team = await loadTeamMap();
    const label = { available: '🟢 Available', busy: '🔴 Busy', away: '🌙 Away' };
    $('teamGrid').replaceChildren(...team.map((t) => {
      const card = el('div', '', 'card team-card');
      const pic = el('span', '', 'pic');
      pic.append(avatar(t.name, 'team'), el('span', '', `dot${t.online ? ' on' : ''}`));
      const who = el('div', '', 'who');
      who.append(el('strong', `${t.name}${t.owner ? ' 👑' : ''}`));
      if (t.status || t.statusText) who.append(el('span', [label[t.status], t.statusText].filter(Boolean).join(' · '), 'small-line'));
      who.append(el('span', t.online ? 'Online now' : t.lastSeen ? `Last seen ${when(t.lastSeen)}` : 'Not signed in', 'muted small-line'));
      if (t.roblox) who.append(el('span', `Roblox: @${t.roblox}`, 'muted small-line'));
      who.append(el('span', t.perms, 'muted small-line'));
      card.append(pic, who);
      return card;
    }));
  }

  // ---------------------------------------------------------- sign-ins (owner)

  async function loadSignins() {
    if (!me || !me.owner) return;
    const q = new URLSearchParams();
    for (const [k, id] of [['who', 'siWho'], ['kind', 'siKind'], ['from', 'siFrom'], ['to', 'siTo']]) if ($(id).value) q.set(k, $(id).value);
    const r = await api(`/api/signins?${q}`);
    if ($('siKind').options.length === 1) for (const [k, v] of Object.entries(r.kinds)) $('siKind').append(Object.assign(el('option', v), { value: k }));
    const picked = $('siWho').value;
    $('siWho').replaceChildren(Object.assign(el('option', 'Everyone'), { value: '' }), ...r.accounts.map((a) => Object.assign(el('option', a.name), { value: a.name })));
    $('siWho').value = picked;
    const signedIn = r.accounts.filter((a) => a.devices.length);
    fillList($('siNow'), signedIn, (a) => {
      const li = el('li');
      li.append(avatar(a.name, 'tiny'), el('span', `${a.name} · ${a.devices.map((d) => `${d.device}${d.ip ? ` · IP ${d.ip}` : ''} (last used ${d.lastSeen ? when(d.lastSeen) : '?'})`).join(', ')}`, 'list-text'));
      if (!a.owner) {
        const b = el('button', 'Sign out');
        b.type = 'button';
        b.addEventListener('click', () => (confirm(`Sign ${a.name} out of every device?`) ? post('/api/signins', { op: 'signout', name: a.name }).then((x) => { toast(x.message, true); return loadSignins(); }).catch(fail) : null));
        li.append(b);
      }
      return li;
    }, 'Nobody is signed in.');
    const icon = { in: '✅', failed: '⛔', out: '👋', locked: '🔒', ended: '⏏️' };
    const tbody = $('siTable').querySelector('tbody');
    tbody.replaceChildren(...r.rows.map((x) => {
      const tr = el('tr');
      const whoCell = el('td');
      whoCell.append(avatar(x.who, 'tiny'), document.createTextNode(x.who));
      const details = [x.note, x.newDevice ? 'New device' : '', x.kind === 'in' ? (x.twoStep ? 'Two-step used' : 'No two-step') : ''].filter(Boolean).join(' · ');
      tr.append(el('td', new Date(x.at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })), whoCell, el('td', `${icon[x.kind] || ''} ${r.kinds[x.kind] || x.kind}`), el('td', x.device || '-'), el('td', x.ip || '-', 'si-ip'), el('td', details || '-'));
      if (x.kind === 'failed') tr.classList.add('failed');
      return tr;
    }));
    if (!r.rows.length) tbody.replaceChildren(Object.assign(el('tr'), { innerHTML: '<td colspan="6" class="muted">Nothing found.</td>' }));
    if (typeof labelTables === 'function') labelTables();
  }

  // ---------------------------------------------------------- my notes, my activity

  async function loadNotes() {
    const r = await api('/api/mynotes');
    if (document.activeElement !== $('myNotes')) $('myNotes').value = r.text;
  }
  function wireNotes() {
    $('myNotes').addEventListener('input', () => {
      $('notesSaved').textContent = 'Saving…';
      clearTimeout(notesTimer);
      notesTimer = setTimeout(() => post('/api/mynotes', { text: $('myNotes').value }).then(() => { $('notesSaved').textContent = `Saved ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`; }).catch(fail), 900);
    });
  }
  async function loadMyActivity() {
    const r = await api('/api/myactivity');
    fillList($('myActivity'), r.rows, (x) => {
      const li = el('li');
      if (!x.ok) li.classList.add('failed');
      li.append(el('span', `${x.what}${x.details ? ` · ${x.details}` : ''}`, 'list-text'), el('span', when(x.at), 'when'));
      return li;
    }, 'Nothing yet.');
  }

  // ---------------------------------------------------------- starred players, player tools

  function drawStarred() {
    const list = (prefs && prefs.starred) || [];
    fillList($('starredList'), list, (p) => {
      const li = el('li');
      const b = el('button', `@${p.name}`, 'link');
      b.type = 'button';
      b.addEventListener('click', () => { $('globalInput').value = p.name; $('globalSearch').requestSubmit(); });
      li.append(b);
      return li;
    }, 'No starred players yet.');
  }
  function isStarred(id) {
    return ((prefs && prefs.starred) || []).some((p) => Number(p.id) === Number(id));
  }
  function drawPlayerTools() {
    if (!currentPlayer) return;
    let bar = document.getElementById('playerTools');
    if (!bar) {
      bar = el('div', '', 'player-tools');
      bar.id = 'playerTools';
      const top = document.querySelector('#player .player-top');
      top.after(bar);
    }
    const p = currentPlayer;
    const star = el('button', isStarred(p.id) ? '⭐ Starred' : '☆ Star', `star-btn${isStarred(p.id) ? ' on' : ''}`);
    star.type = 'button';
    star.setAttribute('aria-pressed', String(isStarred(p.id)));
    star.addEventListener('click', () => {
      const list = (prefs.starred || []).filter((x) => Number(x.id) !== Number(p.id));
      if (!isStarred(p.id)) {
        if (list.length >= 30) return toast('You can star up to 30 players.', false);
        list.unshift({ id: p.id, name: p.name });
      }
      return savePrefs({ starred: list }).then(() => { drawPlayerTools(); drawStarred(); }).catch(fail);
    });
    const copy = (label, text) => {
      const b = el('button', label);
      b.type = 'button';
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast(`Copied: ${text}`, true);
        } catch {
          prompt('Copy this:', text);
        }
      });
      return b;
    };
    const print = el('button', '🖨 Print report');
    print.type = 'button';
    print.addEventListener('click', () => window.print());
    bar.replaceChildren(star, copy(`Copy Roblox ID (${p.id})`, String(p.id)), copy('Copy username', p.name), copy('Copy profile link', `https://www.roblox.com/users/${p.id}/profile`), print);
  }

  // ---------------------------------------------------------- what's new, keyboard shortcuts

  function overlay(title, kids) {
    const wrap = el('div', '', 'jump');
    const box = el('div', '', 'jump-box keys-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const ok = el('button', 'Close', 'primary');
    ok.type = 'button';
    const close = () => wrap.remove();
    ok.addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    box.append(el('h3', title), ...kids, ok);
    wrap.append(box);
    document.body.append(wrap);
    ok.focus();
    return { wrap, ok };
  }
  /** A banner at the top (doesn't block anything) until they press "Got it". */
  function showWhatsNew(news) {
    if (!news || document.getElementById('whatsNew')) return;
    const box = el('div', '', 'team-notice whats-new');
    box.id = 'whatsNew';
    box.setAttribute('role', 'note');
    const ul = el('ul');
    for (const n of news.NOTES) ul.append(el('li', n));
    const ok = el('button', 'Got it');
    ok.type = 'button';
    ok.addEventListener('click', () => {
      box.remove();
      post('/api/me', { op: 'seenNews' }).catch(() => {});
    });
    box.append(el('strong', "🎉 What's new on the dashboard"), ul, ok);
    $('teamNotice').after(box);
  }
  function showShortcuts() {
    if ($('app').hidden || document.getElementById('jump')) return;
    const ul = el('ul', '', 'keys-list');
    for (const [k, t] of [['/', 'Find a player'], ['Ctrl + K', 'Quick jump to any page or player (⌘ + K on Mac)'], ['?', 'Show these shortcuts'], ['Esc', 'Close a menu or pop-up']]) {
      const li = el('li');
      li.append(el('kbd', k), document.createTextNode(` ${t}`));
      ul.append(li);
    }
    overlay('Keyboard shortcuts', [ul]);
  }

  // ---------------------------------------------------------- owner extras: notice receipts, login message, links, system

  function linkRow(l = {}) {
    const row = el('div', '', 'row link-row');
    const label = Object.assign(document.createElement('input'), { maxLength: 40, placeholder: 'Name, e.g. Our Roblox group', value: l.label || '', className: 'lk-label' });
    const url = Object.assign(document.createElement('input'), { maxLength: 300, placeholder: 'https://…', value: l.url || '', className: 'lk-url' });
    label.setAttribute('aria-label', 'Link name');
    url.setAttribute('aria-label', 'Link address');
    const del = el('button', 'Remove');
    del.type = 'button';
    del.addEventListener('click', () => row.remove());
    row.append(label, url, del);
    return row;
  }
  async function loadLinks() {
    const r = await api('/api/links');
    $('linksCard').hidden = !r.links.length;
    fillList($('linksList'), r.links, (l) => {
      const li = el('li');
      const a = el('a', l.label);
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      li.append(a);
      return li;
    }, '');
    if (r.canEdit) {
      $('loginMsgText').value = r.loginMessage;
      $('linkRows').replaceChildren(...(r.links.length ? r.links.map(linkRow) : [linkRow()]));
      const n = r.notice;
      $('noticeSeen').textContent = n ? `Seen by ${n.seen.length}${n.seen.length ? ` (${n.seen.join(', ')})` : ''}. Not seen yet: ${n.notYet.length ? n.notYet.join(', ') : 'nobody'}.` : '';
    }
  }
  async function loadSystem() {
    const r = await api('/api/system');
    const up = r.uptime >= 86400 ? `${Math.floor(r.uptime / 86400)} days` : r.uptime >= 3600 ? `${Math.floor(r.uptime / 3600)} hours` : `${Math.floor(r.uptime / 60)} minutes`;
    const rows = [
      `Running for ${up}`,
      `Free disk space: ${r.diskFreeGb === null ? 'unknown' : `${r.diskFreeGb} GB of ${r.diskTotalGb} GB`}`,
      `Bot data: ${r.dataMb} MB in ${r.dataFiles} files`,
      `Backups: ${r.backups}${r.lastBackup ? ` (newest: ${r.lastBackup})` : ''}`,
      `Memory used: ${r.memoryMb} MB`,
      `Node.js ${r.node} · dashboard ${r.dashboard}`,
    ];
    $('sysInfo').replaceChildren(...rows.map((t) => el('li', t)));
  }
  function wireOwnerMore() {
    $('loginMsgSave').addEventListener('click', () => post('/api/links', { op: 'login', text: $('loginMsgText').value }).then((x) => toast(x.message, true)).catch(fail));
    $('linkAdd').addEventListener('click', () => ($('linkRows').children.length >= 12 ? toast('Up to 12 links.', false) : $('linkRows').append(linkRow())));
    $('linkSave').addEventListener('click', () => {
      const list = [...$('linkRows').querySelectorAll('.link-row')].map((r) => ({ label: r.querySelector('.lk-label').value, url: r.querySelector('.lk-url').value })).filter((l) => l.label.trim() || l.url.trim());
      post('/api/links', { links: list }).then((x) => { toast(x.message, true); return loadLinks(); }).catch(fail);
    });
    $('siForm').addEventListener('submit', (e) => { e.preventDefault(); loadSignins().catch(fail); });
    $('meStatus').addEventListener('change', () => {
      const v = $('meStatus').value;
      const text = v ? prompt('Add a short status message? (optional, e.g. "Back at 6")', myInfo.statusText || '') : '';
      post('/api/me', { op: 'status', status: v, statusText: text === null ? myInfo.statusText || '' : text }).then((x) => { toast(x.message, true); return refreshMe(); }).catch(fail);
    });
  }

  // ---------------------------------------------------------- team notice

  function showNotice(n) {
    $('teamNotice').hidden = !n;
    if (!n) return;
    $('teamNoticeText').textContent = n.text;
    $('teamNoticeBy').textContent = `From ${n.by}, ${when(n.at)}`;
    $('teamNoticeOk').onclick = () => {
      $('teamNotice').hidden = true;
      post('/api/prefs', { op: 'seenNotice', at: n.at }).then((r) => { prefs = r.prefs; }).catch(() => {});
    };
  }

  // ---------------------------------------------------------- notification bell

  async function loadBell() {
    if ($('app').hidden) return;
    const r = await api('/api/bell');
    $('bellCount').hidden = !r.total;
    $('bellCount').textContent = r.total > 99 ? '99+' : String(r.total);
    $('bellBtn').setAttribute('aria-label', r.total ? `Notifications: ${r.total} need you` : 'Notifications: nothing new');
    const box = $('bellBox');
    if (!r.items.length) {
      box.replaceChildren(el('p', 'Nothing needs you right now. 🎉', 'muted'));
      return;
    }
    const ul = el('ul');
    for (const it of r.items) {
      const b = el('button');
      b.type = 'button';
      b.append(el('span', it.label), el('span', String(it.count), 'n'));
      b.addEventListener('click', () => {
        box.hidden = true;
        $('bellBtn').setAttribute('aria-expanded', 'false');
        showPage(it.page);
      });
      const li = el('li');
      li.append(b);
      ul.append(li);
    }
    box.replaceChildren(ul);
  }
  function wireBell() {
    $('bellBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      const open = $('bellBox').hidden;
      $('bellBox').hidden = !open;
      $('bellBtn').setAttribute('aria-expanded', String(open));
      if (open) loadBell().catch(() => {});
    });
    document.addEventListener('click', (e) => {
      if (!$('bellBox').hidden && !e.target.closest('.bell-wrap')) {
        $('bellBox').hidden = true;
        $('bellBtn').setAttribute('aria-expanded', 'false');
      }
    });
  }

  // ---------------------------------------------------------- quick jump (Ctrl+K)

  function openJump() {
    if ($('app').hidden || document.getElementById('jump')) return;
    const wrap = el('div', '', 'jump');
    wrap.id = 'jump';
    const box = el('div', '', 'jump-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Quick jump');
    const input = Object.assign(document.createElement('input'), { placeholder: 'Search pages, players, cases, tickets, appeals, bugs…', maxLength: 60 });
    input.setAttribute('aria-label', 'Page or player');
    const ul = el('ul');
    ul.setAttribute('role', 'listbox');
    box.append(input, ul);
    wrap.append(box);
    document.body.append(wrap);
    let sel = 0;
    let items = [];
    const close = () => wrap.remove();
    let draw = () => {
      const q = input.value.trim().toLowerCase();
      const pages = navButtons().filter((b) => !b.hidden).map((b) => ({ label: pageLabel(b), go: () => showPage(b.dataset.page) })).filter((x) => !q || x.label.toLowerCase().includes(q));
      items = [...pages.slice(0, 12)];
      if (q && /^[a-z0-9_ .]{2,20}$/i.test(input.value.trim())) items.push({ label: `Find player “${input.value.trim()}”`, go: () => { $('globalInput').value = input.value.trim(); $('globalSearch').requestSubmit(); } });
      if (q.length >= 2 && window.SEARCH) {
        for (const f of window.SEARCH.findFeatures(q, 12).filter((x) => x.kind !== 'page').slice(0, 5)) items.push({ label: `${f.pageName} › ${f.text}`, go: () => window.SEARCH.goTo(f) });
        items.push({ label: `🔎 See everything for “${input.value.trim()}”`, go: () => window.SEARCH.open(input.value.trim()) });
      }
      sel = Math.min(sel, Math.max(0, items.length - 1));
      ul.replaceChildren(...items.map((it, i) => {
        const b = el('button', it.label);
        b.type = 'button';
        b.classList.toggle('sel', i === sel);
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', String(i === sel));
        b.addEventListener('click', () => { close(); it.go(); });
        const li = el('li');
        li.append(b);
        return li;
      }));
      if (!items.length) ul.replaceChildren(el('li', 'Nothing matches.', 'muted'));
    };
    let found = []; // from "search everything"
    let searchTimer = null;
    const baseDraw = draw;
    draw = () => {
      baseDraw();
      if (!found.length) return;
      for (const g of found) {
        ul.append(Object.assign(el('li', `${g.title}${g.more ? ` (+${g.more} more)` : ''}`, 'grp'), { role: 'presentation' }));
        for (const it of g.items) {
          const b = el('button', '', 'res');
          b.type = 'button';
          b.append(el('span', it.text), el('span', it.at ? when(it.at) : '', 'when'));
          b.addEventListener('click', () => {
            close();
            if (g.key === 'cases' && it.player) { $('globalInput').value = it.player; $('globalSearch').requestSubmit(); return; }
            if (g.key === 'adminlog') { showPage('adminlog'); setTimeout(() => { if ($('alQ')) { $('alQ').value = it.q; $('alForm').requestSubmit(); } }, 300); return; }
            showPage(g.page);
          });
          const li = el('li');
          li.append(b);
          ul.append(li);
        }
      }
    };
    input.addEventListener('input', () => {
      sel = 0;
      found = [];
      draw();
      clearTimeout(searchTimer);
      const q = input.value.trim();
      if (q.length < 2) return;
      searchTimer = setTimeout(() => api(`/api/searchall?q=${encodeURIComponent(q)}`).then((r) => {
        if (input.value.trim() !== q || !document.getElementById('jump')) return;
        found = r.groups;
        draw();
      }).catch(() => {}), 250);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      if (e.key === 'Enter' && items[sel]) { e.preventDefault(); close(); items[sel].go(); }
      if (e.key === 'Escape') close();
    });
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    draw();
    input.focus();
  }

  // ---------------------------------------------------------- saved replies

  async function loadReplies() {
    const r = await api('/api/replies');
    replies = r.replies;
    attachReplies();
    if (!$('replyList')) return;
    $('replyForm').hidden = !r.canEdit;
    const label = { reason: 'Reason', dm: 'DM', appeal: 'Appeal / bug reply' };
    fillList($('replyList'), replies, (x) => {
      const li = el('li');
      li.append(el('span', `${label[x.kind]}: ${x.text}`, 'list-text'));
      if (r.canEdit) {
        const b = el('button', 'Remove');
        b.type = 'button';
        b.addEventListener('click', () => post('/api/replies', { op: 'remove', id: x.id }).then(loadReplies).catch(fail));
        li.append(b);
      }
      return li;
    }, 'Nothing saved yet. Add reasons you type often, like "Exploiting" or "Spamming".');
  }
  /** Reason boxes get suggestions; DM boxes get a pick-list above them. */
  function attachReplies() {
    let list = document.getElementById('savedReasons');
    if (!list) {
      list = document.createElement('datalist');
      list.id = 'savedReasons';
      document.body.append(list);
    }
    list.replaceChildren(...replies.filter((r) => r.kind === 'reason').map((r) => Object.assign(document.createElement('option'), { value: r.text })));
    for (const input of document.querySelectorAll('input[id$="Reason"], input[id$="reason"], input#aReason, input[placeholder*="eason"]')) input.setAttribute('list', 'savedReasons');
    const dms = replies.filter((r) => r.kind === 'dm');
    for (const box of document.querySelectorAll('textarea#aDm, textarea[id$="Dm"], textarea[id$="Message"]')) {
      let pick = box.previousElementSibling && box.previousElementSibling.classList.contains('saved-pick') ? box.previousElementSibling : null;
      if (!dms.length) { if (pick) pick.remove(); continue; }
      if (!pick) {
        pick = document.createElement('select');
        pick.className = 'saved-pick';
        pick.setAttribute('aria-label', 'Use a saved message');
        pick.addEventListener('change', () => {
          if (!pick.value) return;
          box.value = pick.value;
          box.dispatchEvent(new Event('input', { bubbles: true }));
          pick.value = '';
        });
        box.before(pick);
      }
      pick.replaceChildren(Object.assign(el('option', 'Use a saved message…'), { value: '' }), ...dms.map((r) => Object.assign(el('option', r.text.slice(0, 80)), { value: r.text })));
    }
  }

  /** A small box for typing a message, with saved appeal/bug replies. Resolves to the text, or null if cancelled. */
  function ask(title, kind = 'appeal') {
    return new Promise((resolve) => {
      const wrap = el('div', '', 'jump');
      const box = el('div', '', 'jump-box ask-box');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', title);
      const t = el('textarea');
      t.maxLength = 900;
      t.setAttribute('aria-label', title);
      const saved = replies.filter((r) => r.kind === kind);
      const kids = [el('strong', title)];
      if (saved.length) {
        const pick = document.createElement('select');
        pick.className = 'saved-pick';
        pick.setAttribute('aria-label', 'Use a saved reply');
        pick.append(Object.assign(el('option', 'Use a saved reply…'), { value: '' }), ...saved.map((r) => Object.assign(el('option', r.text.slice(0, 80)), { value: r.text })));
        pick.addEventListener('change', () => { if (pick.value) t.value = pick.value; });
        kids.push(pick);
      }
      const row = el('div', '', 'buttons spaced');
      const ok = el('button', 'OK', 'primary');
      const no = el('button', 'Cancel');
      ok.type = 'button';
      no.type = 'button';
      const done = (v) => { wrap.remove(); resolve(v); };
      ok.addEventListener('click', () => done(t.value));
      no.addEventListener('click', () => done(null));
      t.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      row.append(ok, no);
      box.append(...kids, t, row);
      wrap.append(box);
      document.body.append(wrap);
      t.focus();
    });
  }

  function wireReplies() {
    $('replyForm').addEventListener('submit', (e) => {
      e.preventDefault();
      post('/api/replies', { op: 'add', kind: $('replyKind').value, text: $('replyText').value }).then(() => { $('replyText').value = ''; toast('Saved.', true); return loadReplies(); }).catch(fail);
    });
  }

  // ---------------------------------------------------------- saved filters (Admin log, Moderation history)

  const FILTER_FORMS = { alForm: 'Admin log', histForm: 'Moderation history' };
  function formFields(form) {
    const out = {};
    for (const f of form.querySelectorAll('input[id], select[id]')) out[f.id] = f.type === 'checkbox' ? f.checked : f.value;
    return out;
  }
  function drawFilterChips() {
    for (const formId of Object.keys(FILTER_FORMS)) {
      const form = $(formId);
      if (!form) continue;
      let bar = document.getElementById(`${formId}Saved`);
      if (!bar) {
        bar = el('div', '', 'filter-chips');
        bar.id = `${formId}Saved`;
        form.after(bar);
      }
      const mine = ((prefs && prefs.filters) || []).filter((f) => f.form === formId);
      const kids = [el('span', mine.length ? 'Saved searches:' : '', 'muted small')];
      for (const f of mine) {
        const chip = el('span', '', 'chip');
        const go = el('button', f.name);
        go.type = 'button';
        go.addEventListener('click', () => {
          for (const [id, v] of Object.entries(f.fields)) {
            const x = $(id);
            if (!x) continue;
            if (x.type === 'checkbox') x.checked = Boolean(v);
            else x.value = v;
          }
          form.requestSubmit();
        });
        const x = el('button', '✕', 'x');
        x.type = 'button';
        x.setAttribute('aria-label', `Delete saved search ${f.name}`);
        x.addEventListener('click', () => savePrefs({ filters: prefs.filters.filter((y) => y.id !== f.id) }).then(drawFilterChips).catch(fail));
        chip.append(go, x);
        kids.push(chip);
      }
      const add = el('button', '☆ Save this search');
      add.type = 'button';
      add.addEventListener('click', async () => {
        const name = prompt('Name this search (e.g. "Bans this week"):', '');
        if (!name || !name.trim()) return;
        if ((prefs.filters || []).length >= 20) return toast('You can save up to 20 searches.', false);
        await savePrefs({ filters: [...(prefs.filters || []), { name: name.trim().slice(0, 40), form: formId, fields: formFields(form) }] }).catch(fail);
        drawFilterChips();
        return toast('Saved. It\'s one click away now.', true);
      });
      kids.push(add);
      bar.replaceChildren(...kids);
    }
  }

  // ---------------------------------------------------------- team to-do

  async function loadTodos() {
    const r = await api('/api/todos');
    const mineOnly = $('todoMine').checked;
    const meName = r.me.toLowerCase();
    const open = r.todos.filter((t) => !t.done && (!mineOnly || (t.who || '').toLowerCase() === meName));
    const done = r.todos.filter((t) => t.done).slice(0, 30);
    const people = [...new Set(r.todos.map((t) => t.who).filter(Boolean).concat([r.me]))];
    $('todoPeople').replaceChildren(...people.map((p) => Object.assign(document.createElement('option'), { value: p })));
    const row = (t) => {
      const li = el('li');
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: t.done });
      box.setAttribute('aria-label', `Done: ${t.text}`);
      box.addEventListener('change', () => post('/api/todos', { op: 'toggle', id: t.id }).then((x) => { toast(x.message, true); return loadTodos(); }).catch(fail));
      const late = !t.done && t.due && t.due < Date.now() - 86_400_000;
      li.classList.toggle('late', Boolean(late));
      li.classList.toggle('done', t.done);
      li.append(box, el('span', t.text, 't'));
      const whoBit = el('span', '', 'muted small');
      if (t.who) whoBit.append(avatar(t.who, 'tiny'), document.createTextNode(t.who));
      else whoBit.textContent = 'Nobody yet';
      li.append(whoBit);
      if (t.due) li.append(el('span', `📅 ${new Date(t.due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${late ? ' (late)' : ''}`, 'due small'));
      if (!t.done) {
        const take = el('button', (t.who || '').toLowerCase() === meName ? 'Let go' : "I'll do it");
        take.type = 'button';
        take.addEventListener('click', () => post('/api/todos', { op: 'take', id: t.id }).then(loadTodos).catch(fail));
        li.append(take);
      }
      const rm = el('button', 'Remove');
      rm.type = 'button';
      rm.addEventListener('click', () => (confirm(`Remove "${t.text}"?`) ? post('/api/todos', { op: 'remove', id: t.id }).then(loadTodos).catch(fail) : null));
      li.append(rm);
      return li;
    };
    fillList($('todoList'), open, row, mineOnly ? 'Nothing for you. 🎉' : 'Nothing to do. 🎉');
    fillList($('todoDone'), done, row, 'Nothing done yet.');
  }
  function wireTodos() {
    $('todoForm').addEventListener('submit', (e) => {
      e.preventDefault();
      post('/api/todos', { op: 'add', text: $('todoText').value, who: $('todoWho').value, due: $('todoDue').value })
        .then(() => { $('todoText').value = ''; $('todoWho').value = ''; $('todoDue').value = ''; return loadTodos(); })
        .catch(fail);
    });
    $('todoMine').addEventListener('change', () => loadTodos().catch(fail));
  }

  // ---------------------------------------------------------- calendar

  const ymOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  async function loadCalendar() {
    if (!calMonth) calMonth = ymOf(new Date());
    const r = await api(`/api/calendar?month=${calMonth}`);
    const [y, m] = calMonth.split('-').map(Number);
    $('calTitle').textContent = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const first = new Date(y, m - 1, 1);
    const startDow = (first.getDay() + 6) % 7; // Monday first
    const daysIn = new Date(y, m, 0).getDate();
    const byDay = new Map();
    for (const it of r.items) {
      const d = new Date(it.at);
      if (d.getFullYear() !== y || d.getMonth() !== m - 1) continue;
      const k = d.getDate();
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(it);
    }
    const kids = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => el('div', d, 'cal-dow'));
    for (let i = 0; i < startDow; i++) kids.push(el('div', '', 'cal-day empty'));
    const today = new Date();
    for (let d = 1; d <= daysIn; d++) {
      const day = el('div', '', 'cal-day');
      const date = new Date(y, m - 1, d);
      if (date.toDateString() === today.toDateString()) day.classList.add('today');
      const items = byDay.get(d) || [];
      if (!items.length) day.classList.add('empty');
      day.append(el('span', date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }).replace(/^\w+ /, (x) => (window.innerWidth <= 760 ? x : '')), 'd'));
      for (const it of items.slice(0, 4)) {
        const time = it.allDay ? '' : `${new Date(it.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} `;
        const x = el('span', `${time}${it.title}`, `cal-item ${it.kind}`);
        x.title = `${time}${it.title}`;
        day.append(x);
      }
      if (items.length > 4) day.append(el('span', `+${items.length - 4} more`, 'cal-item cal-more'));
      kids.push(day);
    }
    $('calGrid').replaceChildren(...kids);
  }
  function wireCalendar() {
    const step = (n) => {
      const [y, m] = (calMonth || ymOf(new Date())).split('-').map(Number);
      calMonth = ymOf(new Date(y, m - 1 + n, 1));
      loadCalendar().catch(fail);
    };
    $('calPrev').addEventListener('click', () => step(-1));
    $('calNext').addEventListener('click', () => step(1));
    $('calToday').addEventListener('click', () => { calMonth = ymOf(new Date()); loadCalendar().catch(fail); });
  }

  // ---------------------------------------------------------- trends

  async function loadTrends() {
    const r = await api('/api/trends');
    $('trendCards').replaceChildren(...r.series.map((s) => {
      const card = el('section', '', 'card wide');
      card.append(el('h3', s.title));
      const line = el('p', `${s.last4} in the last 4 weeks`, 'muted small');
      if (s.change !== null) {
        const ch = el('span', ` ${s.change > 0 ? '▲' : s.change < 0 ? '▼' : '='} ${Math.abs(s.change)}% on the 4 weeks before`, `trend-change ${s.change > 0 ? 'up' : s.change < 0 ? 'down' : ''}`);
        line.append(ch);
      }
      const chart = el('div', '', 'chart');
      card.append(line, chart);
      if (window.FEATURES && window.FEATURES.bars) window.FEATURES.bars(chart, s.weeks, { suffix: ` ${s.key === 'cases' ? 'cases' : s.key}`, every: 2 });
      else chart.textContent = s.weeks.map((w) => `${w.label}: ${w.count}`).join(' · ');
      return card;
    }));
  }

  // ---------------------------------------------------------- full player profile

  async function playerExtra(user) {
    currentPlayer = { id: Number(user.id), name: user.name };
    drawPlayerTools();
    const box = $('pExtra');
    if (!box) return;
    box.hidden = true;
    if (!can('lists')) return;
    const r = await api(`/api/playerextra?id=${encodeURIComponent(user.id)}&name=${encodeURIComponent(user.name)}`);
    const parts = [];
    const section = (title, list, fn, empty) => {
      const div = el('div');
      div.append(el('h4', title));
      const ul = el('ul', '', 'list');
      fillList(ul, list || [], fn, empty);
      div.append(ul);
      return div;
    };
    const row = (text, at) => {
      const li = el('li');
      li.append(el('span', text, 'list-text'), el('span', at ? when(at) : '', 'when'));
      return li;
    };
    const top = el('p', '', 'muted small');
    const bits = [];
    if (r.ordersWeek !== undefined) bits.push(`☕ ${r.ordersWeek} order${r.ordersWeek === 1 ? '' : 's'} this week`);
    if (r.practice) bits.push(`🎯 practice till best: ${r.practice.best} (${r.practice.rounds} rounds)`);
    bits.push(r.discordLinked ? '🔗 Discord linked' : 'Discord not linked');
    top.textContent = bits.join(' · ');
    parts.push(el('h4', 'Everything else'), top);
    const cols = el('div', '', 'two-col');
    cols.append(
      section('Cases', r.cases, (c) => row(`#${c.n} ${c.action}${c.reason ? ` · ${c.reason}` : ''} — by ${c.by}`, c.at), 'No cases.'),
      section('Ban appeals', r.appeals, (a) => row(`#${a.id} ${a.type} ban · ${a.status}${a.decidedBy ? ` by ${a.decidedBy}` : ''}`, a.at), 'No appeals.'),
    );
    const cols2 = el('div', '', 'two-col');
    cols2.append(
      section('Tickets', r.tickets, (t) => row(`#${t.id} ${t.type} · ${t.status}`, t.created), r.discordLinked ? 'No tickets.' : 'Not linked, so tickets are unknown.'),
      section('Bug reports', r.bugs, (b) => row(`#${b.id} ${b.what} · ${b.status}`, b.at), 'No bug reports.'),
    );
    parts.push(cols, cols2);
    box.replaceChildren(...parts);
    box.hidden = false;
  }

  // ---------------------------------------------------------- help guide

  function inline(text) {
    // escape, then **bold**, `code`, [link](url)
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    return esc(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  /** Turns the guide's Markdown into page sections (headings, lists, tables, code). */
  function renderHelp(md) {
    const body = $('helpBody');
    const toc = $('helpToc');
    body.replaceChildren();
    toc.replaceChildren();
    let section = null;
    let list = null;
    let table = null;
    let code = null;
    const flush = () => { list = null; table = null; };
    const newSection = (level, text) => {
      section = el('section');
      const id = `help-${body.children.length}`;
      section.id = id;
      const h = document.createElement(level === 1 ? 'h2' : level === 2 ? 'h3' : 'h4');
      h.innerHTML = inline(text);
      section.append(h);
      body.append(section);
      if (level <= 3) {
        const a = el('a', text.replace(/[`*]/g, ''), level === 3 ? 'sub' : '');
        a.href = `#${id}`;
        a.addEventListener('click', (e) => { e.preventDefault(); section.scrollIntoView({ behavior: 'smooth' }); });
        a.dataset.for = id;
        toc.append(a);
      }
    };
    newSection(1, 'Start here');
    for (const raw of md.split(/\r?\n/)) {
      if (code) {
        if (/^```/.test(raw)) { code = null; continue; }
        code.textContent += `${raw}\n`;
        continue;
      }
      if (/^```/.test(raw)) { flush(); code = el('pre'); section.append(code); continue; }
      const h = /^(#{1,4})\s+(.*)$/.exec(raw);
      if (h) { flush(); newSection(h[1].length, h[2]); continue; }
      if (/^\s*\|/.test(raw)) {
        if (/^\s*\|\s*-/.test(raw)) continue;
        const cells = raw.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!table) { table = el('table'); section.append(table); const tr = el('tr'); for (const c of cells) { const th = el('th'); th.innerHTML = inline(c); tr.append(th); } table.append(tr); continue; }
        const tr = el('tr');
        for (const c of cells) { const td = el('td'); td.innerHTML = inline(c); tr.append(td); }
        table.append(tr);
        continue;
      }
      const li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(raw);
      if (li) {
        if (!list) { list = document.createElement(/^\s*\d/.test(raw) ? 'ol' : 'ul'); section.append(list); }
        const x = el('li');
        x.innerHTML = inline(li[1]);
        list.append(x);
        continue;
      }
      flush();
      if (!raw.trim()) continue;
      const p = el('p');
      p.innerHTML = inline(raw);
      section.append(p);
    }
    if (body.firstChild && body.firstChild.children.length === 1) body.firstChild.remove(); // empty "Start here"
  }
  function searchHelp() {
    const q = $('helpSearch').value.trim().toLowerCase();
    let hits = 0;
    for (const s of $('helpBody').querySelectorAll('section')) {
      const hit = !q || s.textContent.toLowerCase().includes(q);
      s.classList.toggle('hidden-by-search', !hit);
      const a = $('helpToc').querySelector(`[data-for="${s.id}"]`);
      if (a) a.hidden = !hit;
      if (hit) hits += 1;
    }
    $('helpNote').textContent = q ? `${hits} section${hits === 1 ? '' : 's'} mention "${q}".` : '';
  }
  async function loadHelp() {
    if (helpText === null) {
      const r = await api('/api/help');
      helpText = r.text;
      renderHelp(helpText);
    }
    searchHelp();
  }

  // ---------------------------------------------------------- owner tools + sharing help

  async function loadOwnerExtras() {
    const r = await api('/api/notice');
    const helpNav = document.querySelector('#nav [data-help-nav]');
    if (helpNav && !me.owner) {
      if (r.helpForStaff) {
        helpNav.removeAttribute('data-perm');
        helpNav.hidden = false;
      } else {
        helpNav.setAttribute('data-perm', 'owner');
        helpNav.hidden = true;
      }
    }
    if (me.owner) {
      $('noticeText').value = r.notice && r.notice.text ? r.notice.text : '';
      $('helpShare').checked = r.helpForStaff;
    }
  }
  function wireOwnerExtras() {
    $('noticeSave').addEventListener('click', () => post('/api/notice', { text: $('noticeText').value }).then((x) => toast(x.message, true)).catch(fail));
    $('helpShare').addEventListener('change', () => post('/api/notice', { op: 'help', on: $('helpShare').checked }).then((x) => toast(x.message, true)).catch(fail));
  }

  // ---------------------------------------------------------- v38: staff comments

  const commentCache = {};
  /** Adds "💬 Staff comments" to every list row with data-comment-id. Comments never go to Discord. */
  async function attachComments(list, kind) {
    if (!list) return;
    const rows = [...list.querySelectorAll('li[data-comment-id]')];
    if (!rows.length) return;
    const r = await api(`/api/comments?kind=${kind}&ids=${rows.map((x) => encodeURIComponent(x.dataset.commentId)).join(',')}`).catch(() => null);
    if (!r) return;
    for (const row of rows) {
      const id = row.dataset.commentId;
      commentCache[`${kind}:${id}`] = r.comments[id] || [];
      if (row.querySelector('.c-btn')) row.querySelector('.c-btn').remove();
      if (row.querySelector('.comments')) row.querySelector('.comments').remove();
      const n = commentCache[`${kind}:${id}`].length;
      const btn = el('button', `💬 Staff comments${n ? ` (${n})` : ''}`, 'c-btn');
      btn.type = 'button';
      btn.setAttribute('aria-expanded', 'false');
      const box = el('div', '', 'comments');
      box.hidden = true;
      btn.addEventListener('click', () => {
        box.hidden = !box.hidden;
        btn.setAttribute('aria-expanded', String(!box.hidden));
        if (!box.hidden) drawComments(box, kind, id, btn);
      });
      row.append(btn, box);
    }
  }
  function drawComments(box, kind, id, btn) {
    const list = commentCache[`${kind}:${id}`] || [];
    const kids = list.map((c) => {
      const d = el('div', '', 'c');
      d.append(avatar(c.by, 'tiny'), el('strong', c.by), el('span', when(c.at), 'meta'));
      if (me && (me.owner || c.by.toLowerCase() === me.name.toLowerCase())) {
        const x = el('button', 'Remove');
        x.type = 'button';
        x.className = 'link small';
        x.addEventListener('click', () => post('/api/comments', { op: 'remove', kind, id, commentId: c.id }).then(() => reload()).catch(fail));
        d.append(document.createTextNode(' '), x);
      }
      d.append(el('p', c.text));
      return d;
    });
    if (!list.length) kids.push(el('p', 'No comments yet. Only staff on the dashboard see these.', 'muted small'));
    const t = el('textarea');
    t.maxLength = 1000;
    t.placeholder = 'Write a comment for the team…';
    t.setAttribute('aria-label', 'New staff comment');
    const send = el('button', 'Post comment', 'primary');
    send.type = 'button';
    send.addEventListener('click', () => post('/api/comments', { kind, id, text: t.value }).then(() => reload()).catch(fail));
    kids.push(t, send);
    box.replaceChildren(...kids);
    async function reload() {
      const r = await api(`/api/comments?kind=${kind}&ids=${encodeURIComponent(id)}`);
      commentCache[`${kind}:${id}`] = r.comments[id] || [];
      const n = commentCache[`${kind}:${id}`].length;
      btn.textContent = `💬 Staff comments${n ? ` (${n})` : ''}`;
      drawComments(box, kind, id, btn);
    }
  }

  // ---------------------------------------------------------- v38: when is the team online

  async function loadOnline() {
    const allowed = me && (me.owner || can('accounts') || can('host') || can('ranks'));
    $('onlineCard').hidden = !allowed;
    if (!allowed) return;
    const who = $('onlineWho').value;
    const r = await api(`/api/onlinetimes${who ? `?who=${encodeURIComponent(who)}` : ''}`);
    if ($('onlineWho').options.length === 1) for (const n of r.people) $('onlineWho').append(Object.assign(el('option', n), { value: n.toLowerCase() }));
    const max = Math.max(0.1, ...r.grid.flat());
    const head = el('tr');
    head.append(el('th', ''));
    for (let h = 0; h < 24; h++) head.append(el('th', h % 3 === 0 ? String(h).padStart(2, '0') : ''));
    const rows = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => {
      const tr = el('tr');
      tr.append(el('th', d));
      r.grid[i].forEach((v, h) => {
        const td = el('td', v ? String(v) : '');
        const level = v ? Math.min(4, Math.ceil((v / max) * 4)) : 0;
        if (level) td.classList.add(`v${level}`);
        td.title = `${d} ${String(h).padStart(2, '0')}:00: ${v} ${who ? 'days' : 'people'} on average`;
        tr.append(td);
      });
      return tr;
    });
    $('onlineHeat').replaceChildren(head, ...rows);
    $('onlineNote').textContent = r.tracked ? `Average ${who ? 'weeks this person was on' : 'number of people on the dashboard'} at each hour (UK time), over the last ${r.weeks} weeks. Darker = busier. Counting started with this update.` : 'Nothing yet. This fills in as people use the dashboard (counting started with this update).';
  }

  // ---------------------------------------------------------- v38: welcome tour

  const TOUR = [
    { sel: () => ($('menuBtn') && $('menuBtn').offsetParent ? $('menuBtn') : $('nav')), title: 'The menu', text: "Every page is here. You only see the pages you're allowed to use. On a phone, tap ☰ (or the bar at the bottom)." },
    { sel: () => $('globalInput'), title: 'Find a player', text: 'Type a Roblox username to see everything about them: history, strikes, notes, cases and more.' },
    { sel: () => $('jumpBtn'), title: 'Quick jump and search', text: 'Search everything at once (pages, players, cases, tickets, appeals, bugs). Shortcut: Ctrl + K.' },
    { sel: () => $('bellBtn'), title: 'Notifications', text: 'The bell shows what needs you right now, like appeals or to-dos given to you.' },
    { sel: () => $('meStatus'), title: 'Your status', text: "Let the team know if you're Available, Busy or Away." },
    { sel: () => document.querySelector('#nav [data-page="todo"]'), title: 'Team to-do', text: 'Shared jobs for the team. Press "I\'ll do it" to take one.' },
    { sel: () => document.querySelector('#nav [data-page="account"]'), title: 'My account', text: 'Your password, two-step login, profile picture and My look (theme, colours, menu and more).' },
  ];
  let tourStep = -1;
  function endTour() {
    tourStep = -1;
    for (const x of document.querySelectorAll('.tour-hl')) x.classList.remove('tour-hl');
    const c = document.getElementById('tourCard');
    if (c) c.remove();
    post('/api/tour', {}).catch(() => {});
  }
  function showTourStep(i) {
    for (const x of document.querySelectorAll('.tour-hl')) x.classList.remove('tour-hl');
    const steps = TOUR.filter((s) => { const t = s.sel(); return t && !t.hidden; });
    if (i < 0 || i >= steps.length) return endTour();
    tourStep = i;
    const s = steps[i];
    const target = s.sel();
    target.classList.add('tour-hl');
    if (target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
    let card = document.getElementById('tourCard');
    if (!card) {
      card = el('div', '', 'tour-card');
      card.id = 'tourCard';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-live', 'polite');
      document.body.append(card);
    }
    const back = el('button', 'Back');
    back.type = 'button';
    back.disabled = i === 0;
    back.addEventListener('click', () => showTourStep(i - 1));
    const next = el('button', i === steps.length - 1 ? 'Finish' : 'Next', 'primary');
    next.type = 'button';
    next.addEventListener('click', () => showTourStep(i + 1));
    const skip = el('button', 'Skip tour', 'link');
    skip.type = 'button';
    skip.addEventListener('click', endTour);
    const row = el('div', '', 'buttons');
    row.append(back, next, skip);
    card.replaceChildren(el('span', `Step ${i + 1} of ${steps.length}`, 'step'), el('h3', s.title), el('p', s.text), row);
    next.focus();
    return undefined;
  }
  function startTour() {
    const offer = document.getElementById('tourOffer');
    if (offer) offer.remove();
    document.body.classList.remove('nav-open'); // close the phone menu if it's open
    showTourStep(0);
  }
  function offerTour() {
    if (document.getElementById('tourOffer')) return;
    const box = el('div', '', 'team-notice');
    box.id = 'tourOffer';
    box.setAttribute('role', 'note');
    const go = el('button', 'Start the tour', 'primary');
    go.type = 'button';
    go.addEventListener('click', startTour);
    const no = el('button', 'No thanks');
    no.type = 'button';
    no.addEventListener('click', () => { box.remove(); post('/api/tour', {}).catch(() => {}); });
    const row = el('div', '', 'buttons');
    row.append(go, no);
    box.append(el('strong', `👋 Welcome${me ? `, ${me.name}` : ''}!`), el('p', 'New here? A 1-minute tour shows you around the dashboard.'), row);
    $('teamNotice').after(box);
  }

  // ---------------------------------------------------------- start, page visits

  async function onLoggedIn() {
    const r = await api('/api/prefs');
    prefs = r.prefs;
    // First time: keep the theme this device was already using
    if (!r.saved && typeof store !== 'undefined' && store.get('theme', 'dark') === 'light') prefs = await savePrefs({ theme: 'light' }).catch(() => prefs);
    applyPrefs();
    showNotice(r.notice);
    await loadTeamMap().catch(() => {});
    const mine = await refreshMe().catch(() => null);
    drawStarred();
    loadLinks().catch(() => {});
    const t = await api('/api/tour').catch(() => null);
    if (t && t.offer) offerTour();
    else if (mine && mine.whatsNew) showWhatsNew(mine.whatsNew);
    await loadOwnerExtras().catch(() => {});
    await loadReplies().catch(() => {});
    drawFilterChips();
    loadBell().catch(() => {});
    if (bellTimer) clearInterval(bellTimer);
    bellTimer = setInterval(() => { if (!$('app').hidden && document.visibilityState !== 'hidden') loadBell().catch(() => {}); }, 60_000);
  }

  async function visit(page) {
    if (page === 'account') {
      drawLook();
      await Promise.all([loadNotes(), loadMyActivity(), me && me.owner ? loadSystem().catch(() => {}) : null, loadLinks().catch(() => {})]);
    }
    if (page === 'team') { await loadTeam(); await loadOnline().catch(() => {}); }
    if (page === 'adminlog') await loadSignins();
    if (page === 'overview') { drawStarred(); loadLinks().catch(() => {}); }
    if (page === 'todo') await loadTodos();
    if (page === 'calendar') await loadCalendar();
    if (page === 'trends') await loadTrends();
    if (page === 'help') await loadHelp();
    if (page === 'adminlog' || page === 'moderation') drawFilterChips();
    attachReplies();
  }

  function start() {
    rememberDefaults();
    wireLook();
    wireBell();
    wireReplies();
    wireTodos();
    wireCalendar();
    wireOwnerExtras();
    wireOwnerMore();
    wireNotes();
    $('tourAgain').addEventListener('click', () => { if (typeof showPage === 'function') showPage('overview'); setTimeout(startTour, 300); });
    $('onlineWho').addEventListener('change', () => loadOnline().catch(fail));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tourStep >= 0) endTour(); });
    $('jumpBtn').addEventListener('click', openJump);
    $('helpSearch').addEventListener('input', searchHelp);
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openJump();
      }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') || (document.activeElement && document.activeElement.isContentEditable);
      if (e.key === '?' && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        showShortcuts();
      }
    });
    // When the app appears (after logging in), load this account's look.
    const watch = () => {
      const shown = !$('app').hidden && me;
      if (shown && startedFor !== me.name) {
        startedFor = me.name;
        helpText = null;
        onLoggedIn().catch(() => {});
      }
      if (!shown && $('app').hidden) startedFor = null;
    };
    new MutationObserver(watch).observe($('app'), { attributes: true, attributeFilter: ['hidden'] });
    watch();
  }

  window.PERSONAL = { visit, playerExtra, ask, applyPrefs, savePrefs, openJump, loadBell, avatar, attachComments, startTour, get prefs() { return prefs; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
