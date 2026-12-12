'use strict';

/* v48:
   1. Short menu: an admin can pick the pages someone's menu shows (Staff accounts > Edit access).
      Their permissions don't change, and "Show all pages" at the bottom of the menu opens the rest.
   2. "Make it yours": a welcome setup on someone's first login (look, colour, text size,
      menu side, start page). Skip keeps everything as it was. Uses app.js, personal.js, custom.js. */

(() => {
  const ALWAYS = new Set(['overview', 'search', 'account', 'help', 'customise']);
  const allKey = () => `dd-menu-all-${me ? me.name.toLowerCase() : ''}`;
  const showingAll = () => { try { return localStorage.getItem(allKey()) === '1'; } catch { return false; } };
  const setShowingAll = (on) => { try { if (on) localStorage.setItem(allKey(), '1'); else localStorage.removeItem(allKey()); } catch { /* private browsing */ } };

  // ------------------------------------------------------------ short menu

  function applyMenu() {
    const menu = me && Array.isArray(me.menu) && me.menu.length ? new Set(me.menu) : null;
    const all = !menu || showingAll();
    for (const b of document.querySelectorAll('#nav button[data-page]')) {
      b.classList.toggle('menu-short-hidden', !all && !ALWAYS.has(b.dataset.page) && !menu.has(b.dataset.page));
    }
    // a group heading with nothing left under it is hidden too
    for (const g of document.querySelectorAll('#nav .nav-group')) {
      let n = g.nextElementSibling;
      let any = false;
      while (n && !n.classList.contains('nav-group')) {
        if (n.matches('button[data-page]') && !n.hidden && !n.classList.contains('menu-short-hidden') && !n.classList.contains('user-hidden')) any = true;
        n = n.nextElementSibling;
      }
      g.classList.toggle('menu-short-hidden', !all && !any);
    }
    let btn = $('navAllBtn');
    if (!menu) {
      if (btn) btn.hidden = true;
      return;
    }
    if (!btn) {
      btn = el('button', '', 'nav-all');
      btn.id = 'navAllBtn';
      btn.type = 'button';
      btn.addEventListener('click', () => { setShowingAll(!showingAll()); applyMenu(); });
      $('nav').append(btn);
    }
    btn.hidden = false;
    btn.textContent = all ? '▴ Show my short menu' : '▾ Show all pages';
  }

  // ------------------------------------------------------------ welcome setup

  const ACCENTS = [['#3d8bd9', 'Blue'], ['#8b5cf6', 'Purple'], ['#e05a9b', 'Pink'], ['#e5484d', 'Red'], ['#f5a524', 'Orange'], ['#2fa36b', 'Green'], ['#14b8a6', 'Teal']];
  let open = false;

  function choice(label, options, current, onPick) {
    const wrap = el('div', '', 'wl-row');
    wrap.append(el('div', label, 'wl-label'));
    const row = el('div', '', 'wl-choices');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    for (const [value, text, swatch] of options) {
      const b = el('button', swatch ? '' : text, 'wl-choice');
      b.type = 'button';
      b.dataset.value = value;
      if (swatch) {
        b.classList.add('wl-swatch');
        b.style.setProperty('--sw', value);
        b.title = text;
        b.setAttribute('aria-label', text);
      }
      const mark = () => { for (const x of row.children) { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); } };
      if (value === current) { b.classList.add('active'); b.setAttribute('aria-pressed', 'true'); } else b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => { mark(); onPick(value); });
      row.append(b);
    }
    wrap.append(row);
    return wrap;
  }

  async function showWelcome() {
    if (open || !window.PERSONAL || !window.CUSTOM) return;
    open = true;
    await window.CUSTOM.ready().catch(() => {});
    const P = window.PERSONAL;
    const before = { theme: P.prefs.theme, accent: P.prefs.accent || '', size: P.prefs.size || 'm' };
    let changedPrefs = false;
    const setPref = (patch) => { changedPrefs = true; P.savePrefs(patch).catch((err) => toast(err.message, false)); };

    const box = el('div', '', 'welcome');
    box.id = 'welcome';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'welcomeTitle');
    const card = el('div', '', 'welcome-card');
    const h = el('h2', `Welcome, ${me.name}! Make it yours`);
    h.id = 'welcomeTitle';
    card.append(h, el('p', 'Pick how your dashboard looks. Everything changes straight away so you can see it, and only you see your choices.', 'muted'));

    const look = window.CUSTOM.look;
    card.append(
      choice('Ready-made look', [['', 'Standard'], ...window.CUSTOM.presetNames().map((n) => [n, n])], '', (v) => { if (v) window.CUSTOM.usePreset(v); else window.CUSTOM.revert(); }),
      choice('Light or dark', [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match my device']], before.theme, (v) => setPref({ theme: v })),
      choice('Colour', ACCENTS.map(([c, n]) => [c, n, true]), before.accent || '#3d8bd9', (v) => setPref({ accent: v })),
      choice('Text size', [['s', 'Small'], ['m', 'Normal'], ['l', 'Large']], before.size, (v) => setPref({ size: v })),
      choice('Side menu', [['left', 'On the left'], ['right', 'On the right']], look.sideRight ? 'right' : 'left', (v) => window.CUSTOM.preview({ sideRight: v === 'right' })),
    );
    // start page: the pages in their menu
    const startWrap = el('div', '', 'wl-row');
    startWrap.append(el('label', 'Open this page when I log in', 'wl-label'));
    const sel = el('select');
    sel.id = 'wlStart';
    sel.append(Object.assign(el('option', 'Overview'), { value: '' }));
    for (const b of document.querySelectorAll('#nav button[data-page]')) {
      if (b.hidden || b.classList.contains('menu-short-hidden') || b.dataset.page === 'overview') continue;
      const name = [...b.childNodes].filter((n) => !(n.classList && (n.classList.contains('ico') || n.classList.contains('nav-badge')))).map((n) => n.textContent).join('').trim();
      sel.append(Object.assign(el('option', name), { value: b.dataset.page }));
    }
    sel.value = look.startPage || '';
    sel.addEventListener('change', () => window.CUSTOM.preview({ startPage: sel.value }));
    startWrap.firstChild.htmlFor = 'wlStart';
    startWrap.append(sel);
    card.append(startWrap);
    if (me.menu && me.menu.length) card.append(el('p', 'Your menu shows the pages you use most. Tap "Show all pages" at the bottom of the menu for the rest.', 'small muted'));
    card.append(el('p', 'You can change all of this later in Customise and My account.', 'small muted'));

    const buttons = el('div', '', 'buttons wl-buttons');
    const go = el('button', 'Save and start', 'primary');
    go.type = 'button';
    go.id = 'wlSave';
    const skip = el('button', 'Skip for now');
    skip.type = 'button';
    skip.id = 'wlSkip';
    buttons.append(go, skip);
    card.append(buttons);
    box.append(card);
    document.body.append(box);
    document.body.classList.add('welcome-open');
    go.focus();

    const close = async () => {
      box.remove();
      document.body.classList.remove('welcome-open');
      open = false;
      me.welcome = false;
      await api('/api/me', { op: 'welcomeDone' }).catch(() => {});
    };
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        await window.CUSTOM.commit();
        await close();
        toast('Saved. Enjoy your dashboard!', true);
        if (sel.value) showPage(sel.value);
      } catch (err) {
        go.disabled = false;
        toast(err.message, false);
      }
    });
    skip.addEventListener('click', async () => {
      window.CUSTOM.revert();
      if (changedPrefs) await P.savePrefs(before).catch(() => {});
      await close();
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') skip.click(); });
  }

  /** Called after each overview load (app.js). */
  function start(need2fa) {
    applyMenu();
    if (me && me.welcome && !need2fa) setTimeout(() => { if (me && me.welcome) showWelcome(); }, 600);
  }

  window.WELCOME = { start, applyMenu, showWelcome };
})();
