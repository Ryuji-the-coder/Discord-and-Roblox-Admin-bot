'use strict';

/* v43 "Customise": deep layout changes, only for the person making them.
   Saved with the rest of their look (/api/prefs, key "look"). Uses app.js helpers. */

(() => {
  const DEFAULT = {
    font: 'system', radius: 12, gap: 16, shadow: false, border: true, width: 'full', columns: 'auto',
    sideWidth: 'normal', sideRight: false, autoHideSide: false, bg: 'none', bgColor: '', cardColor: '', textColor: '', mutedColor: '', sideColor: '',
    buttons: 'rounded', bigButtons: false, stripes: false, headings: 'normal', headerHide: [], clock: false, timeFormat: '24', toastPos: 'bottom',
    startPage: '', greeting: '', navLabels: {}, navIcons: {}, groupsCollapsed: [], cards: {}, css: '',
  };
  const PRESETS = {
    'Clean and roomy': { radius: 16, gap: 24, shadow: true, border: false, columns: 'auto', buttons: 'pill', bg: 'none', headings: 'normal' },
    Compact: { radius: 6, gap: 8, shadow: false, border: true, columns: '3', buttons: 'rounded', headings: 'small' },
    'Big and easy': { radius: 14, gap: 20, bigButtons: true, columns: '1', font: 'readable', headings: 'normal' },
    Sharp: { radius: 0, gap: 12, shadow: false, border: true, buttons: 'square', headings: 'caps' },
    'Night café': { bg: 'night', bgColor: '#0f0c1a', cardColor: '#1c1730', sideColor: '#140f24', textColor: '#efeaff', mutedColor: '#a59cc4', radius: 14, shadow: true },
    'Sunset': { bg: 'sunset', cardColor: '#2a1e24', radius: 16, shadow: true },
    'Ocean': { bg: 'ocean', cardColor: '#14232e', sideColor: '#0f1a22', radius: 12 },
    'Forest': { bg: 'forest', cardColor: '#17241b', sideColor: '#111b14', radius: 12 },
  };
  let saved = { ...DEFAULT };
  let look = { ...DEFAULT };
  let arranging = false;
  let started = false;
  let clockTimer = null;
  let cssLink = null;

  const slug = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'card';
  const deepCopy = (x) => JSON.parse(JSON.stringify(x));

  // ------------------------------------------------------------- applying

  function cardsOf(page) {
    const sec = document.querySelector(`.page[data-page="${page}"]`);
    if (!sec) return [];
    const out = [];
    for (const grid of sec.querySelectorAll(':scope > .grid, :scope > div > .grid, :scope > .grid-wrap > .grid')) {
      for (const c of grid.children) if (c.classList && c.classList.contains('card')) out.push(c);
    }
    const seen = new Map();
    for (const c of out) {
      if (!c.dataset.cid) {
        const h = c.querySelector('h2, h3');
        let id = c.dataset.card || c.id || slug(h ? h.textContent : 'card');
        const n = (seen.get(id) || 0) + 1;
        seen.set(id, n);
        if (n > 1) id = `${id}-${n}`;
        c.dataset.cid = slug(id);
      }
    }
    return out;
  }

  function applyCards(page) {
    const conf = (look.cards && look.cards[page]) || { order: [], hidden: [], collapsed: [] };
    const cards = cardsOf(page);
    cards.forEach((c, i) => {
      const at = conf.order.indexOf(c.dataset.cid);
      c.style.order = at >= 0 ? String(at) : String(conf.order.length + i);
      c.classList.toggle('look-hidden', conf.hidden.includes(c.dataset.cid));
      c.classList.toggle('look-collapsed', conf.collapsed.includes(c.dataset.cid));
    });
    if (arranging) drawArrangeTools(page);
  }

  function applyNav() {
    for (const b of document.querySelectorAll('#nav button[data-page]')) {
      const page = b.dataset.page;
      const ico = b.querySelector('.ico');
      if (b.dataset.origLabel === undefined) {
        b.dataset.origLabel = [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
        if (ico) b.dataset.origIcon = ico.textContent;
      }
      const label = look.navLabels[page] || b.dataset.origLabel;
      for (const n of [...b.childNodes]) if (n.nodeType === 3) n.remove();
      const badge = b.querySelector('.nav-badge');
      if (badge) b.insertBefore(document.createTextNode(label), badge);
      else b.append(document.createTextNode(label));
      if (ico) ico.textContent = look.navIcons[page] || b.dataset.origIcon;
    }
    // collapsible groups
    for (const g of document.querySelectorAll('#nav .nav-group')) {
      const name = g.dataset.groupName || g.textContent.replace(/^[▸▾]\s*/, '').trim();
      g.dataset.groupName = name;
      const closed = look.groupsCollapsed.includes(name);
      g.textContent = `${closed ? '▸' : '▾'} ${name}`;
      g.classList.add('nav-group-toggle');
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute('aria-expanded', String(!closed));
      let n = g.nextElementSibling;
      while (n && !n.classList.contains('nav-group')) {
        n.classList.toggle('group-closed', closed && !n.classList.contains('active'));
        n = n.nextElementSibling;
      }
      if (!g.dataset.wired) {
        g.dataset.wired = '1';
        const toggle = () => {
          const list = new Set(look.groupsCollapsed);
          if (list.has(g.dataset.groupName)) list.delete(g.dataset.groupName); else list.add(g.dataset.groupName);
          look.groupsCollapsed = [...list];
          saved.groupsCollapsed = [...list];
          applyNav();
          save({ quiet: true, only: 'groupsCollapsed' }).catch(() => {});
        };
        g.addEventListener('click', toggle);
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      }
    }
  }

  function apply() {
    const root = document.documentElement;
    const body = document.body;
    root.style.setProperty('--radius', `${look.radius}px`);
    root.style.setProperty('--look-gap', `${look.gap}px`);
    const vars = { bgColor: '--bg', cardColor: '--card', textColor: '--text', mutedColor: '--muted', sideColor: '--side' };
    for (const [k, v] of Object.entries(vars)) {
      if (look[k]) root.style.setProperty(v, look[k]);
      else root.style.removeProperty(v);
    }
    root.style.setProperty('--side-w', look.sideWidth === 'narrow' ? '200px' : look.sideWidth === 'wide' ? '300px' : '248px');
    for (const c of [...body.classList]) if (c.startsWith('look-')) body.classList.remove(c);
    const add = (c, on = true) => { if (on) body.classList.add(c); };
    add(`look-font-${look.font}`, look.font !== 'system');
    add(`look-width-${look.width}`, look.width !== 'full');
    add(`look-cols-${look.columns}`, look.columns !== 'auto');
    add('look-side-right', look.sideRight);
    add('look-autohide', look.autoHideSide);
    add(`look-bg-${look.bg}`, look.bg !== 'none');
    add(`look-buttons-${look.buttons}`, look.buttons !== 'rounded');
    add('look-big-buttons', look.bigButtons);
    add('look-stripes', look.stripes);
    add(`look-headings-${look.headings}`, look.headings !== 'normal');
    add('look-shadow', look.shadow);
    add('look-no-border', !look.border);
    add('look-toast-top', look.toastPos === 'top');
    add('look-gap', look.gap !== 16);
    for (const h of look.headerHide) add(`look-hide-${h}`);
    // clock
    let clock = document.getElementById('lookClock');
    if (look.clock) {
      if (!clock) {
        clock = el('span', '', 'look-clock');
        clock.id = 'lookClock';
        document.querySelector('.topbar').insertBefore(clock, document.getElementById('refresh'));
      }
      const tick = () => { clock.textContent = new Date().toLocaleTimeString('en-GB', { hour: look.timeFormat === '12' ? 'numeric' : '2-digit', minute: '2-digit', hour12: look.timeFormat === '12' }); };
      tick();
      clearInterval(clockTimer);
      clockTimer = setInterval(tick, 15_000);
    } else if (clock) {
      clock.remove();
      clearInterval(clockTimer);
    }
    // greeting on the home page
    let greet = document.getElementById('lookGreeting');
    if (look.greeting) {
      if (!greet) {
        greet = el('p', '', 'look-greeting');
        greet.id = 'lookGreeting';
        const home = document.querySelector('.page[data-page="overview"]');
        if (home) home.prepend(greet);
      }
      const hour = new Date().getHours();
      const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      greet.textContent = look.greeting.replace(/\{name\}/gi, me ? me.name : '').replace(/\{hello\}/gi, part);
    } else if (greet) greet.remove();
    // own CSS (served as a file, so the page's security rules allow it)
    if (look.css && look.css.trim()) {
      if (!cssLink) {
        cssLink = document.createElement('link');
        cssLink.rel = 'stylesheet';
        document.head.append(cssLink);
      }
      cssLink.href = `/api/mycss?v=${encodeURIComponent(String(look.css.length) + look.css.slice(0, 20))}${Date.now()}`;
    } else if (cssLink) {
      cssLink.remove();
      cssLink = null;
    }
    applyNav();
    for (const p of document.querySelectorAll('.page[data-page]')) applyCards(p.dataset.page);
  }

  // ------------------------------------------------------------- saving

  async function load() {
    const r = await api('/api/prefs');
    saved = { ...DEFAULT, ...deepCopy((r.prefs && r.prefs.look) || {}) };
    look = deepCopy(saved);
    apply();
  }

  async function save({ quiet = false } = {}) {
    const r = await api('/api/prefs', { op: 'set', prefs: { look } });
    saved = { ...DEFAULT, ...deepCopy(r.prefs.look || {}) };
    look = deepCopy(saved);
    apply();
    if (!quiet) toast('Saved. Only you see these changes.', true);
  }

  // ------------------------------------------------------------- arranging cards

  function drawArrangeTools(page) {
    for (const c of cardsOf(page)) {
      let bar = c.querySelector(':scope > .arrange-bar');
      if (!bar) {
        bar = el('div', '', 'arrange-bar');
        const b = (txt, title, fn) => { const x = el('button', txt); x.type = 'button'; x.title = title; x.setAttribute('aria-label', title); x.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return x; };
        bar.append(
          b('↑', 'Move up', () => move(page, c.dataset.cid, -1)),
          b('↓', 'Move down', () => move(page, c.dataset.cid, 1)),
          b('⤒', 'Move to the top', () => move(page, c.dataset.cid, -999)),
          b('▁', 'Fold / unfold', () => toggleIn(page, 'collapsed', c.dataset.cid)),
          b('👁', 'Hide / show', () => toggleIn(page, 'hidden', c.dataset.cid)),
        );
        c.prepend(bar);
      }
    }
  }

  function confOf(page) {
    look.cards[page] = look.cards[page] || { order: [], hidden: [], collapsed: [] };
    const conf = look.cards[page];
    const ids = cardsOf(page).sort((a, b) => Number(a.style.order) - Number(b.style.order)).map((c) => c.dataset.cid);
    conf.order = ids;
    return conf;
  }

  function move(page, id, by) {
    const conf = confOf(page);
    const i = conf.order.indexOf(id);
    const j = by === -999 ? 0 : Math.min(conf.order.length - 1, Math.max(0, i + by));
    conf.order.splice(i, 1);
    conf.order.splice(j, 0, id);
    applyCards(page);
    const card = cardsOf(page).find((c) => c.dataset.cid === id);
    if (card) card.scrollIntoView({ block: 'nearest' });
  }

  function toggleIn(page, key, id) {
    const conf = confOf(page);
    conf[key] = conf[key].includes(id) ? conf[key].filter((x) => x !== id) : [...conf[key], id];
    applyCards(page);
  }

  function setArranging(on) {
    arranging = on;
    document.body.classList.toggle('arranging', on);
    if ($('arrangeBar')) $('arrangeBar').hidden = !on;
    if (on) {
      const page = document.querySelector('.page[data-page]:not([hidden])');
      if (page) drawArrangeTools(page.dataset.page);
    } else {
      for (const b of document.querySelectorAll('.arrange-bar')) b.remove();
    }
  }

  // ------------------------------------------------------------- the Customise page

  function bindInputs() {
    const box = document.querySelector('.page[data-page="customise"]');
    for (const input of box.querySelectorAll('[data-look]')) {
      const key = input.dataset.look;
      const read = () => {
        if (input.type === 'checkbox' && input.dataset.list) {
          const set = new Set(look[key]);
          if (input.checked) set.add(input.dataset.list); else set.delete(input.dataset.list);
          return [...set];
        }
        if (input.type === 'checkbox') return input.checked;
        if (input.type === 'range' || input.type === 'number') return Number(input.value);
        if (input.type === 'color') return input.dataset.cleared === '1' ? '' : input.value;
        return input.value;
      };
      const handler = () => {
        if (input.type === 'color') input.dataset.cleared = '0';
        look[key] = read();
        apply();
        showDirty();
      };
      input.addEventListener(input.type === 'text' || input.tagName === 'TEXTAREA' ? 'input' : 'change', handler);
      if (input.type === 'range') input.addEventListener('input', handler);
    }
    for (const b of box.querySelectorAll('[data-clear]')) {
      b.addEventListener('click', () => {
        const input = box.querySelector(`[data-look="${b.dataset.clear}"]`);
        input.dataset.cleared = '1';
        look[b.dataset.clear] = '';
        apply();
        fillInputs();
        showDirty();
      });
    }
  }

  function fillInputs() {
    const box = document.querySelector('.page[data-page="customise"]');
    for (const input of box.querySelectorAll('[data-look]')) {
      const v = look[input.dataset.look];
      if (input.type === 'checkbox' && input.dataset.list) input.checked = (v || []).includes(input.dataset.list);
      else if (input.type === 'checkbox') input.checked = Boolean(v);
      else if (input.type === 'color') { input.value = v || '#000000'; input.dataset.cleared = v ? '0' : '1'; }
      else input.value = v === undefined || v === null ? '' : String(v);
    }
    $('lkRadiusVal').textContent = `${look.radius}px`;
    $('lkGapVal').textContent = `${look.gap}px`;
    drawMenuEditor();
    const start = $('lkStart');
    if (start.options.length < 2) {
      for (const b of document.querySelectorAll('#nav button[data-page]')) {
        if (b.closest('.user-hidden') || b.hidden) continue;
        const o = el('option', b.dataset.origLabel || b.textContent.trim());
        o.value = b.dataset.page;
        start.append(o);
      }
    }
    start.value = look.startPage || '';
  }

  function showDirty() {
    $('lkDirty').hidden = JSON.stringify(look) === JSON.stringify(saved);
    $('lkRadiusVal').textContent = `${look.radius}px`;
    $('lkGapVal').textContent = `${look.gap}px`;
  }

  function drawMenuEditor() {
    const list = $('lkMenu');
    list.replaceChildren();
    for (const b of document.querySelectorAll('#nav button[data-page]')) {
      if (b.style.display === 'none' || b.hidden) continue;
      const page = b.dataset.page;
      const row = el('div', '', 'lk-menu-row');
      const icon = el('input');
      icon.value = look.navIcons[page] || '';
      icon.placeholder = b.dataset.origIcon || '';
      icon.setAttribute('aria-label', `Icon for ${b.dataset.origLabel}`);
      icon.className = 'lk-icon';
      icon.maxLength = 16;
      const label = el('input');
      label.value = look.navLabels[page] || '';
      label.placeholder = b.dataset.origLabel || page;
      label.maxLength = 30;
      label.setAttribute('aria-label', `Name for ${b.dataset.origLabel}`);
      const upd = () => {
        if (icon.value.trim()) look.navIcons[page] = icon.value.trim(); else delete look.navIcons[page];
        if (label.value.trim()) look.navLabels[page] = label.value.trim(); else delete look.navLabels[page];
        applyNav();
        showDirty();
      };
      icon.addEventListener('input', upd);
      label.addEventListener('input', upd);
      row.append(icon, label);
      list.append(row);
    }
  }

  function wire() {
    bindInputs();
    const presets = $('lkPresets');
    for (const [name, p] of Object.entries(PRESETS)) {
      const b = el('button', name, 'chip');
      b.type = 'button';
      b.addEventListener('click', () => { look = { ...look, ...deepCopy(p) }; apply(); fillInputs(); showDirty(); toast(`"${name}" tried on. Press Save to keep it.`, true); });
      presets.append(b);
    }
    $('lkSave').addEventListener('click', () => save().catch((err) => toast(err.message, false)));
    $('lkUndo').addEventListener('click', () => { look = deepCopy(saved); apply(); fillInputs(); showDirty(); });
    $('lkReset').addEventListener('click', () => {
      if (!confirm('Put every Customise setting back to normal? (Your theme and accent colour in My account stay.)')) return;
      look = deepCopy(DEFAULT);
      save().then(fillInputs).catch((err) => toast(err.message, false));
    });
    $('lkArrange').addEventListener('click', () => { setArranging(true); showPage('overview'); toast('Arranging: use the buttons on each card, on any page. Press Done when finished.', true); });
    $('arrangeDone').addEventListener('click', () => { setArranging(false); save().catch((err) => toast(err.message, false)); });
    $('arrangeCancel').addEventListener('click', () => { setArranging(false); look = deepCopy(saved); apply(); });
    $('arrangeShowHidden').addEventListener('change', (e) => document.body.classList.toggle('show-hidden-cards', e.target.checked));
    $('lkExport').addEventListener('click', async () => {
      const code = btoa(unescape(encodeURIComponent(JSON.stringify(look))));
      $('lkCode').value = code;
      try { await navigator.clipboard.writeText(code); toast('Layout code copied. Send it to someone so they can use your layout.', true); } catch { $('lkCode').select(); }
    });
    $('lkImport').addEventListener('click', () => {
      try {
        const data = JSON.parse(decodeURIComponent(escape(atob($('lkCode').value.trim()))));
        if (!data || typeof data !== 'object') throw new Error('bad');
        look = { ...DEFAULT, ...data };
        apply();
        fillInputs();
        showDirty();
        toast('Layout loaded. Press Save to keep it.', true);
      } catch {
        toast("That layout code doesn't work. Copy the whole code.", false);
      }
    });
  }

  // ------------------------------------------------------------- start

  async function startFor() {
    if (started || !me) return;
    started = true;
    await load().catch(() => {});
    if (look.startPage && (!location.hash || location.hash === '#overview') && typeof showPage === 'function') {
      const b = document.querySelector(`#nav button[data-page="${look.startPage}"]`);
      if (b && !b.hidden) showPage(look.startPage);
    }
  }

  async function visit(page) {
    if (!started) await startFor();
    applyNav();
    applyCards(page);
    if (arranging) drawArrangeTools(page);
    if (page === 'customise') {
      if (!document.body.dataset.lkWired) { document.body.dataset.lkWired = '1'; wire(); }
      fillInputs();
      showDirty();
    }
  }

  // Follow logins and logouts (another person may log in on the same device)
  let startedFor = null;
  setInterval(() => {
    const who = typeof me !== 'undefined' && me ? me.name : null;
    if (who === startedFor) return;
    startedFor = who;
    started = false;
    if (who) startFor();
    else { setArranging(false); look = deepCopy(DEFAULT); saved = deepCopy(DEFAULT); apply(); }
  }, 700);
  /** v48 welcome setup: try changes live, then keep or undo them. */
  const preview = (patch) => { look = { ...look, ...deepCopy(patch) }; apply(); };
  const commit = () => save({ quiet: true });
  const revert = () => { look = deepCopy(saved); apply(); };
  const presetNames = () => Object.keys(PRESETS);
  const usePreset = (name) => { if (PRESETS[name]) preview({ ...DEFAULT, navLabels: look.navLabels, navIcons: look.navIcons, cards: look.cards, startPage: look.startPage, sideRight: look.sideRight, ...PRESETS[name] }); };
  const ready = async () => { if (!started) await startFor(); };
  window.CUSTOM = { visit, apply: () => apply(), reload: () => { started = false; return startFor(); }, preview, commit, revert, presetNames, usePreset, ready, get look() { return deepCopy(look); } };
})();
