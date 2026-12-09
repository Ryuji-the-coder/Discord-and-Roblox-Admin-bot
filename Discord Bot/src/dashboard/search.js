'use strict';

/* v44 Search page: one box that finds pages, settings and buttons on any page,
   help guide sections, players, and saved things (cases, appeals, Team space,
   records, handbook, accounts, notes and more). Uses the helpers in app.js. */

(() => {
  const PAGE_SKIP = new Set(['search']);
  const navBtn = (page) => document.querySelector(`#nav button[data-page="${page}"]`);
  const labelOf = (b) => [...b.childNodes].filter((n) => !(n.classList && (n.classList.contains('ico') || n.classList.contains('nav-badge')))).map((n) => n.textContent).join('').trim();
  const canSee = (page) => { const b = navBtn(page); return Boolean(b) && !b.hidden && b.style.display !== 'none'; };
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const wordsOf = (q) => clean(q).toLowerCase().split(' ').filter(Boolean).slice(0, 6);
  const matches = (text, words) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)); };

  // ------------------------------------------------------------ what's on each page
  let index = null;
  let indexFor = null;
  function buildIndex() {
    const who = typeof me !== 'undefined' && me ? me.name : '';
    if (index && indexFor === who) return index;
    const out = [];
    for (const section of document.querySelectorAll('section.page[data-page]')) {
      const page = section.dataset.page;
      if (PAGE_SKIP.has(page) || !canSee(page)) continue;
      const pageName = labelOf(navBtn(page)) || page;
      out.push({ kind: 'page', page, pageName, text: pageName, weight: 5, el: null });
      const seen = new Set();
      const add = (node, kind, weight) => {
        // only the node's own words, not the buttons and choices inside it
        let text = node.textContent;
        if (kind !== 'button' && node.querySelector('button, select, option, textarea, .nav-badge')) {
          const copy = node.cloneNode(true);
          for (const x of copy.querySelectorAll('button, select, option, textarea, .nav-badge')) x.remove();
          text = copy.textContent;
        }
        text = clean(text).slice(0, 90);
        if (text.length < 3 || seen.has(`${kind}|${text}`)) return;
        seen.add(`${kind}|${text}`);
        // the card (or help section) it belongs to, for the "Page › Card" label
        const card = node.closest('.card, details, section.help-section, fieldset');
        const head = card && card !== node ? card.querySelector('h2, h3, summary, legend') : null;
        const where = head && head !== node ? clean(head.textContent).slice(0, 50) : '';
        out.push({ kind, page, pageName, text, where, weight, el: node });
      };
      for (const n of section.querySelectorAll('h2, h3, h4, summary, legend')) add(n, 'heading', 4);
      for (const n of section.querySelectorAll('label, .switch-row > span')) add(n, 'setting', 3);
      for (const n of section.querySelectorAll('button')) if (!n.closest('.arrange-bar')) add(n, 'button', 2);
      for (const n of section.querySelectorAll('p.muted, p.small, .hint')) if (clean(n.textContent).length <= 160) add(n, 'tip', 1);
    }
    index = out;
    indexFor = who;
    return out;
  }

  /** Pages and things on pages that match. Best first. */
  function findFeatures(q, limit = 40) {
    const words = wordsOf(q);
    if (!words.length) return [];
    const hits = buildIndex().filter((x) => matches(`${x.text} ${x.where || ''} ${x.pageName}`, words));
    const score = (x) => x.weight * 10 + (x.text.toLowerCase().startsWith(words[0]) ? 5 : 0) + (matches(x.text, words) ? 3 : 0) - x.text.length / 100;
    return hits.sort((a, b) => score(b) - score(a)).slice(0, limit);
  }

  /** Opens the page and shows where the thing is. */
  function goTo(entry) {
    showPage(entry.page);
    if (!entry.el) return;
    setTimeout(() => {
      const node = entry.el;
      const det = node.closest('details');
      if (det && !det.open) det.open = true;
      const card = node.closest('.card');
      if (card && card.classList.contains('look-collapsed')) card.classList.remove('look-collapsed');
      const target = node.offsetParent ? node : card || node;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('search-flash');
      setTimeout(() => target.classList.remove('search-flash'), 2600);
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) target.focus({ preventScroll: true });
      else if (target.tagName === 'LABEL') { const f = target.querySelector('input, select, textarea') || (target.htmlFor && document.getElementById(target.htmlFor)); if (f) f.focus({ preventScroll: true }); }
    }, 350);
  }

  // ------------------------------------------------------------ drawing
  /** Text with the matching words in bold (no HTML from the data is used). */
  function marked(text, words) {
    const span = el('span');
    const lower = text.toLowerCase();
    let i = 0;
    while (i < text.length) {
      let best = -1;
      let len = 0;
      for (const w of words) { const at = lower.indexOf(w, i); if (at >= 0 && (best < 0 || at < best)) { best = at; len = w.length; } }
      if (best < 0) { span.append(document.createTextNode(text.slice(i))); break; }
      if (best > i) span.append(document.createTextNode(text.slice(i, best)));
      span.append(el('mark', text.slice(best, best + len)));
      i = best + len;
    }
    return span;
  }

  const KIND_ICON = { page: '📄', heading: '▸', setting: '⚙️', button: '🔘', tip: '💡' };
  let filter = 'all';
  let lastQ = '';
  let timer = null;
  let ticket = 0;

  function resultButton(text, sub, words, go, at) {
    const b = el('button', '', 'sr-item');
    b.type = 'button';
    b.append(marked(text, words));
    if (sub) b.append(el('span', sub, 'sr-sub'));
    if (at) b.append(el('span', when(at), 'sr-when'));
    b.addEventListener('click', go);
    const li = el('li');
    li.append(b);
    return li;
  }

  function group(title, count, items, more) {
    const card = el('div', '', 'card sr-group');
    const h = el('h3', `${title} `);
    h.append(el('span', String(count + (more || 0)), 'sr-count'));
    const ul = el('ul', '', 'sr-list');
    ul.append(...items);
    card.append(h, ul);
    if (more) card.append(el('p', `…and ${more} more. Add another word to narrow it down.`, 'muted small'));
    return card;
  }

  const SERVER_GROUPS = { cases: 'records', appeals: 'records', bugs: 'records', tickets: 'records', records: 'records', teamspace: 'team', handbook: 'team', todos: 'team', partners: 'team', accounts: 'team', replies: 'mine', mynotes: 'mine', adminlog: 'records' };

  function openServerItem(g, it) {
    if ((g.key === 'cases' || g.key === 'records') && it.player) { $('globalInput').value = it.player; $('globalSearch').requestSubmit(); return; }
    if (g.key === 'adminlog') { showPage('adminlog'); setTimeout(() => { if ($('alQ')) { $('alQ').value = it.q; $('alForm').requestSubmit(); } }, 300); return; }
    if (g.key === 'teamspace' && it.teamType && window.TEAM && window.TEAM.open) { window.TEAM.open(it.teamType); return; }
    if (g.page) showPage(g.page);
  }

  let help = null;
  async function helpSections() {
    if (help) return help;
    try {
      const r = await api('/api/help');
      const out = [];
      let cur = null;
      for (const line of String(r.text || '').split('\n')) {
        const h = /^#{2,3}\s+(.+)/.exec(line);
        if (h) { cur = { title: h[1].replace(/[*`]/g, '').trim(), text: '' }; out.push(cur); } else if (cur) cur.text += ` ${line}`;
      }
      help = out;
    } catch {
      help = [];
    }
    return help;
  }
  function openHelp(q) {
    showPage('help');
    setTimeout(() => { const box = $('helpSearch'); if (box) { box.value = q; box.dispatchEvent(new Event('input', { bubbles: true })); } }, 600);
  }

  async function run(q) {
    q = clean(q);
    lastQ = q;
    const box = $('srResults');
    const words = wordsOf(q);
    if (words.join('').length < 2) {
      box.replaceChildren(el('p', 'Type at least 2 letters.', 'muted'));
      return;
    }
    const my = ++ticket;
    const cards = [];
    // a player?
    if ((filter === 'all' || filter === 'players') && /^[A-Za-z0-9_]{3,20}$/.test(q)) {
      const pc = group('Players', 1, [resultButton(`Find the Roblox player “${q}”`, 'History, strikes, notes, bans and more', words, () => { $('globalInput').value = q; $('globalSearch').requestSubmit(); })]);
      pc.classList.add('sr-player');
      cards.push(pc);
    }
    // pages, settings and buttons
    if (filter === 'all' || filter === 'pages') {
      const f = findFeatures(q, filter === 'pages' ? 80 : 25);
      const pages = f.filter((x) => x.kind === 'page');
      const rest = f.filter((x) => x.kind !== 'page');
      if (pages.length) cards.push(group('Pages', pages.length, pages.map((x) => resultButton(x.text, 'Open page', words, () => goTo(x)))));
      if (rest.length) cards.push(group('Settings, buttons and help', rest.length, rest.map((x) => resultButton(`${KIND_ICON[x.kind] || ''} ${x.text}`, `${x.pageName}${x.where ? ` › ${x.where}` : ''}`, words, () => goTo(x)))));
    }
    // the help guide (START-HERE.md), when this account can see it
    if ((filter === 'all' || filter === 'pages') && canSee('help')) {
      const sections = await helpSections();
      if (my !== ticket) return;
      const hits = sections.filter((x) => matches(`${x.title} ${x.text}`, words)).slice(0, 12);
      if (hits.length) cards.push(group('Help guide', hits.length, hits.map((x) => resultButton(`📘 ${x.title}`, 'Help guide', words, () => openHelp(q)))));
    }
    box.replaceChildren(...cards, el('p', 'Searching saved records…', 'muted small sr-wait'));
    let data = { groups: [] };
    try {
      data = await api(`/api/searchall?full=1&q=${encodeURIComponent(q)}`);
    } catch (err) {
      if (!err.quiet) toast(err.message, false);
    }
    if (my !== ticket) return;
    for (const g of data.groups || []) {
      const kind = SERVER_GROUPS[g.key] || 'records';
      if (filter !== 'all' && filter !== kind && !(filter === 'players' && (g.key === 'records' || g.key === 'cases'))) continue;
      cards.push(group(g.title, g.items.length, g.items.map((it) => resultButton(it.text, g.page ? labelOf(navBtn(g.page) || el('span', g.page)) : 'Player', words, () => openServerItem(g, it), it.at)), g.more));
    }
    const playerOnly = cards.length === 1 && cards[0].classList.contains('sr-player');
    if (!cards.length) cards.push(el('p', `Nothing found for “${q}”. Try fewer or different words.`, 'muted'));
    else if (playerOnly) cards.push(el('p', `Nothing else on the dashboard matches “${q}”.`, 'muted'));
    box.replaceChildren(...cards);
  }

  function wire() {
    $('srForm').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); run($('srQ').value); });
    $('srQ').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run($('srQ').value), 300); });
    for (const b of document.querySelectorAll('#srChips button')) {
      b.addEventListener('click', () => {
        filter = b.dataset.f;
        for (const x of document.querySelectorAll('#srChips button')) { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }
        if (lastQ) run(lastQ);
      });
    }
  }

  let wired = false;
  function visit(page) {
    if (page !== 'search') return;
    if (!wired) { wired = true; wire(); }
    index = null; // rebuild: pages and permissions may have changed
    setTimeout(() => $('srQ').focus(), 50);
    if ($('srQ').value) run($('srQ').value);
  }

  /** Search page opened with some words already in it (from the quick jump box). */
  function open(q) {
    showPage('search');
    $('srQ').value = q || '';
    if (q) run(q);
  }

  window.SEARCH = { visit, open, findFeatures, goTo };
})();
