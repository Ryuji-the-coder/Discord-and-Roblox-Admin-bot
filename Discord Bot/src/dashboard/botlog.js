'use strict';

/* v46 Bot log page: everything the bot logged (bans, kicks, ranks, shift and training claims,
   game actions, lockdowns…) from every Discord server and the dashboard. Updates by itself. */

(() => {
  const ICON = { moderation: '🔨', ranks: '🏅', sessions: '⏱', game: '🎮', discord: '💬', other: '•' };
  let wired = false;
  let oldest = null; // for "Show more"
  let newest = 0; // for the live updates
  let timer = null;
  let servers = [];
  let kinds = {};

  const params = (extra = {}) => {
    const p = new URLSearchParams();
    const add = (k, v) => { if (v) p.set(k, v); };
    add('server', $('blServer').value);
    add('kind', $('blKind').value);
    add('q', $('blQ').value.trim());
    add('who', $('blWho').value.trim());
    add('from', $('blFrom').value);
    add('to', $('blTo').value);
    for (const [k, v] of Object.entries(extra)) add(k, v);
    return p;
  };

  function row(x, fresh) {
    const li = el('li', '', `bl-row bl-${x.kind}${fresh ? ' bl-new' : ''}`);
    const top = el('div', '', 'bl-top');
    top.append(el('span', ICON[x.kind] || '•', 'bl-ico'), el('strong', x.action, 'bl-action'));
    if (x.case) top.append(el('span', `Case #${x.case}`, 'bl-case'));
    if (servers.length > 1 && x.serverName) top.append(el('span', x.serverName, 'server-tag bl-server'));
    const t = el('span', when(x.at), 'bl-when');
    t.title = new Date(x.at).toLocaleString('en-GB');
    top.append(t);
    li.append(top);
    const facts = el('div', '', 'bl-facts');
    if (x.target && x.target !== '-') facts.append(el('span', `About: ${x.target.replace(/\n/g, ' · ')}`));
    if (x.by) facts.append(el('span', `By: ${x.by}`));
    if (facts.childNodes.length) li.append(facts);
    if (x.reason) li.append(el('p', `Reason: ${x.reason}`, 'bl-reason'));
    if (x.details) {
      const d = el('p', x.details, 'bl-details muted small');
      li.append(d);
    }
    // v50: undo a rank change, ban or strike (up to 7 days)
    if (x.undo) {
      const b = el('button', '↶ Undo', 'small secondary bl-undo');
      b.type = 'button';
      b.title = `Undo the ${x.undo.label}`;
      b.addEventListener('click', async () => {
        const why = prompt(`Undo the ${x.undo.label}?\n\nReason (optional):`);
        if (why === null) return;
        b.disabled = true;
        try {
          const r = await api('/api/undo', { id: x.undo.id, fromLog: true, reason: why });
          toast(r.message, true);
          b.textContent = '✓ Undone';
          load().catch(() => {});
        } catch (err) {
          toast(err.message, false);
          b.disabled = false;
        }
      });
      li.append(b);
    }
    return li;
  }

  async function load(more = false) {
    const box = $('blList');
    const r = await api(`/api/botlog?${params(more && oldest ? { before: oldest } : {})}`);
    servers = r.servers || [];
    kinds = r.kinds || {};
    fillFilters();
    if (!more) {
      box.replaceChildren(...r.items.map((x) => row(x, false)));
      newest = r.items.length ? r.items[0].id : Math.max(newest, r.latest || 0);
    } else {
      box.append(...r.items.map((x) => row(x, false)));
    }
    if (r.items.length) oldest = r.items[r.items.length - 1].id;
    $('blMore').hidden = !r.more;
    $('blCount').textContent = more ? $('blCount').textContent : `${r.total} entr${r.total === 1 ? 'y' : 'ies'}${anyFilter() ? ' match' : ''}`;
    if (!box.childNodes.length) box.append(el('li', anyFilter() ? 'Nothing matches. Try fewer filters.' : 'Nothing logged yet. Bans, kicks, ranks, shift and training claims and other bot actions show up here as they happen.', 'muted'));
  }

  const anyFilter = () => ['blServer', 'blKind', 'blQ', 'blWho', 'blFrom', 'blTo'].some((id) => $(id).value);

  let filled = '';
  function fillFilters() {
    const key = JSON.stringify([servers, Object.keys(kinds)]);
    if (key === filled) return;
    filled = key;
    const sv = $('blServer').value;
    $('blServer').replaceChildren(el('option', 'All servers'), ...servers.map((s) => Object.assign(el('option', `${s.name}${s.main ? ' (main)' : ''}`), { value: s.id })));
    $('blServer').firstChild.value = '';
    $('blServer').value = sv;
    $('blServerWrap').hidden = servers.length < 2;
    const kv = $('blKind').value;
    $('blKind').replaceChildren(Object.assign(el('option', 'Everything'), { value: '' }), ...Object.entries(kinds).map(([k, label]) => Object.assign(el('option', `${ICON[k] || ''} ${label}`), { value: k })));
    $('blKind').value = kv;
  }

  /** New entries since we last looked (every 20 seconds while the page is open). */
  async function poll() {
    if (currentPage !== 'botlog' || document.hidden) return;
    try {
      const r = await api(`/api/botlog?${params({ after: newest, limit: 100 })}`);
      if (!r.items.length) return;
      newest = r.items[0].id;
      const box = $('blList');
      if (box.firstChild && box.firstChild.classList && !box.firstChild.classList.contains('bl-row')) box.replaceChildren();
      box.prepend(...r.items.map((x) => row(x, true)));
      $('blCount').textContent = `${r.items.length} new just now`;
    } catch {
      // try again next time
    }
  }

  function wire() {
    let t = null;
    const again = () => { clearTimeout(t); t = setTimeout(() => load().catch((err) => toast(err.message, false)), 300); };
    for (const id of ['blServer', 'blKind', 'blFrom', 'blTo']) $(id).addEventListener('change', again);
    for (const id of ['blQ', 'blWho']) $(id).addEventListener('input', again);
    $('blMore').addEventListener('click', () => load(true).catch((err) => toast(err.message, false)));
    $('blClear').addEventListener('click', () => { for (const id of ['blServer', 'blKind', 'blQ', 'blWho', 'blFrom', 'blTo']) $(id).value = ''; load().catch((err) => toast(err.message, false)); });
    $('blCsv').addEventListener('click', () => { window.location.href = `/api/botlog?${params({ csv: '1' })}`; });
  }

  function visit(page) {
    if (page !== 'botlog') return;
    if (!wired) { wired = true; wire(); }
    load().catch((err) => toast(err.message, false));
    if (!timer) timer = setInterval(poll, 20_000);
  }

  window.BOTLOG = { visit, poll };
})();
