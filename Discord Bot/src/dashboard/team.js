'use strict';

/* v43 pages: Team space (noticeboard, polls, ideas, records, library, planner, money),
   Toolbox (small helpers) and Analytics. Uses the helpers in app.js. */

(() => {
  const fail = (err) => toast(err.message, false);
  const button = (label, cls, fn) => {
    const b = el('button', label, cls);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const bars = (box, items, opts) => (window.FEATURES && window.FEATURES.bars ? window.FEATURES.bars(box, items, opts) : box.replaceChildren(el('p', 'Chart unavailable.', 'muted small')));
  const fmtDT = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const untilText = (ms) => {
    const d = ms - Date.now();
    if (d <= 0) return 'now';
    const days = Math.floor(d / 86_400_000);
    const hours = Math.floor((d % 86_400_000) / 3_600_000);
    const mins = Math.floor((d % 3_600_000) / 60_000);
    return days ? `in ${days} day${days === 1 ? '' : 's'}${hours ? `, ${hours} h` : ''}` : hours ? `in ${hours} h ${mins} min` : `in ${mins} min`;
  };
  const toLocalInput = (ms) => { if (!ms) return ''; const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

  // ================================================================ Team space

  let types = {};
  let group = null;
  let type = null;
  let editing = null;

  async function loadTypes() {
    const r = await api('/api/team/types');
    types = r.types;
    const groups = [...new Set(Object.values(types).map((t) => t.group))];
    if (!group && type && types[type]) group = types[type].group;
    if (!group || !groups.includes(group)) group = groups[0];
    const gbox = $('tmGroups');
    gbox.replaceChildren(...groups.map((g) => {
      const b = button(g, g === group ? 'seg active' : 'seg', () => { group = g; type = null; drawTabs(); loadList().catch(fail); });
      b.setAttribute('aria-pressed', String(g === group));
      return b;
    }));
    drawTabs();
  }

  function drawTabs() {
    for (const b of $('tmGroups').children) { const on = b.textContent === group; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
    const inGroup = Object.entries(types).filter(([, t]) => t.group === group);
    if (!type || !types[type] || types[type].group !== group) type = inGroup[0] ? inGroup[0][0] : null;
    $('tmTypes').replaceChildren(...inGroup.map(([k, t]) => {
      const b = button(`${t.icon} ${t.title}`, k === type ? 'chip active' : 'chip', () => { type = k; editing = null; drawTabs(); loadList().catch(fail); });
      b.setAttribute('aria-pressed', String(k === type));
      return b;
    }));
    drawForm();
  }

  function fieldInput([key, label, kind, opt, required], value) {
    const wrap = el('label', '', kind === 'bool' ? 'switch-row' : 'field');
    let input;
    if (kind === 'long' || kind === 'lines') {
      input = el('textarea');
      input.rows = kind === 'lines' ? 4 : 4;
      input.value = Array.isArray(value) ? value.join('\n') : value || '';
    } else if (kind === 'select') {
      input = el('select');
      for (const o of opt) { const x = el('option', o); x.value = o; input.append(x); }
      if (value) input.value = value;
    } else if (kind === 'multi') {
      input = el('div', '', 'multi-pick');
      for (const o of opt) {
        const l = el('label', '', 'switch-row small');
        const c = el('input');
        c.type = 'checkbox';
        c.value = o;
        c.checked = Array.isArray(value) && value.includes(o);
        l.append(c, document.createTextNode(` ${o}`));
        input.append(l);
      }
    } else {
      input = el('input');
      input.type = kind === 'bool' ? 'checkbox' : kind === 'number' ? 'number' : kind === 'date' ? 'date' : kind === 'datetime' ? 'datetime-local' : kind === 'url' ? 'url' : 'text';
      if (kind === 'bool') input.checked = Boolean(value);
      else if (kind === 'datetime') input.value = toLocalInput(value);
      else input.value = value === null || value === undefined ? '' : String(value);
      if (kind === 'text' && opt) input.maxLength = opt;
      if (kind === 'number') { input.min = opt[0]; input.max = opt[1]; }
    }
    input.dataset.key = key;
    input.dataset.kind = kind;
    if (kind === 'bool') wrap.append(input, document.createTextNode(` ${label}`));
    else wrap.append(document.createTextNode(`${label}${required ? '' : ''}`), input);
    return wrap;
  }

  function readForm() {
    const data = {};
    for (const input of $('tmForm').querySelectorAll('[data-key]')) {
      const k = input.dataset.kind;
      if (k === 'bool') data[input.dataset.key] = input.checked;
      else if (k === 'multi') data[input.dataset.key] = [...input.querySelectorAll('input:checked')].map((c) => c.value);
      else if (k === 'datetime') data[input.dataset.key] = input.value ? new Date(input.value).getTime() : null;
      else data[input.dataset.key] = input.value;
    }
    return data;
  }

  function drawForm() {
    const t = types[type];
    const form = $('tmForm');
    form.replaceChildren();
    if (!t) { $('tmAbout').textContent = 'Nothing here for your account.'; return; }
    $('tmAbout').textContent = `${t.about}${t.private ? ' 🔒 Private.' : ''}`;
    if (!t.rights.add && !editing) { form.hidden = true; return; }
    form.hidden = false;
    form.append(el('h4', editing ? 'Change it' : t.onePer ? 'Your entry' : `Add to ${t.title}`));
    for (const f of t.fields) form.append(fieldInput(f, editing ? editing.data[f[0]] : undefined));
    const row = el('div', '', 'buttons');
    const save = el('button', editing ? 'Save changes' : t.onePer ? 'Save mine' : 'Add', 'primary');
    save.type = 'submit';
    row.append(save);
    if (editing) row.append(button('Cancel', '', () => { editing = null; drawForm(); }));
    form.append(row);
  }

  async function loadList() {
    if (!type) { $('tmList').replaceChildren(); return; }
    const t = types[type];
    const r = await api(`/api/team/list?type=${type}`);
    $('tmTotals').hidden = !r.totals;
    if (r.totals) $('tmTotals').textContent = `In: R$ ${num(r.totals.in)} · Out: R$ ${num(r.totals.out)} · Balance: R$ ${num(r.totals.balance)}`;
    // reading the list counts as reading the notices (shown straight away, saved below)
    const unread = t.reads ? r.items.filter((x) => !x.read) : [];
    for (const i of unread) { i.read = true; i.readCount += 1; if (i.readBy) i.readBy = [...i.readBy, me.name]; }
    const q = $('tmSearch').value.trim().toLowerCase();
    const items = r.items.filter((i) => !q || JSON.stringify(i.data).toLowerCase().includes(q) || i.by.toLowerCase().includes(q));
    fillList($('tmList'), items, (i) => drawItem(t, i), t.rights.add ? 'Nothing yet. Add the first one above.' : 'Nothing yet.');
    // mark noticeboard posts as read
    for (const i of unread) api('/api/team/change', { op: 'read', type, id: i.id }).catch(() => {});
    window.TEAM.refreshBadge();
  }

  function drawItem(t, i) {
    const li = el('li', '', `tm-item${i.data.pinned ? ' pinned' : ''}`);
    const d = i.data;
    const head = el('div', '', 'tm-head');
    const titleKey = t.fields[0][0];
    let title = d.title || d.question || d.term || d.who || d[titleKey] || '';
    if (type === 'award') title = `${d.badge}: ${d.who}`;
    if (type === 'ledger') title = `${d.kind === 'Out' ? '−' : '+'} R$ ${num(d.amount)}: ${d.what}`;
    if (type === 'availability') title = `${i.by}: ${(d.days || []).join(', ')}`;
    if (type === 'payout') title = `${d.who}: ${d.prize}`;
    if (type === 'social') title = `${d.where}${d.when ? ` · ${fmtDT(d.when)}` : ''}`;
    head.append(el('strong', `${d.pinned ? '📌 ' : ''}${title}`));
    if (i.status) head.append(el('span', i.status, `tm-status s-${i.status.toLowerCase().replace(/[^a-z]+/g, '-')}`));
    li.append(head);
    // body
    for (const [key, label, kind] of t.fields) {
      const v = d[key];
      if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || key === titleKey || ['pinned', 'title', 'question'].includes(key)) continue;
      if (type === 'award' && (key === 'badge' || key === 'who')) continue;
      if (type === 'ledger' && ['kind', 'amount', 'what'].includes(key)) continue;
      if (type === 'availability' && key === 'days') continue;
      if (type === 'payout' && ['who', 'prize'].includes(key)) continue;
      if (type === 'social' && ['where', 'when'].includes(key)) continue;
      if (type === 'poll' && key === 'options') continue;
      if (kind === 'url') { const a = el('a', label.replace(/ \(optional\)/, '')); a.href = v; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(el('div', '', 'small'), a); continue; }
      if (kind === 'datetime') { li.append(el('div', `${label}: ${fmtDT(v)}${key === 'when' && v > Date.now() ? ` (${untilText(v)})` : ''}`, 'small')); continue; }
      if (kind === 'lines') { const ul = el('ul', '', 'tm-lines'); for (const x of v) ul.append(el('li', x)); li.append(el('div', label, 'small muted'), ul); continue; }
      if (kind === 'bool') continue;
      li.append(el('div', kind === 'long' ? v : `${label}: ${Array.isArray(v) ? v.join(', ') : v}`, kind === 'long' ? 'tm-long' : 'small'));
    }
    // countdown
    if (type === 'countdown') li.append(el('div', d.when > Date.now() ? `⏳ ${untilText(d.when)}` : '✅ It\'s happened', 'tm-countdown'));
    // poll
    if (t.votes === 'choice') {
      const total = i.counts.reduce((a, b) => a + b, 0);
      const box = el('div', '', 'tm-poll');
      d.options.forEach((o, n) => {
        const pct = total ? Math.round((i.counts[n] / total) * 100) : 0;
        const row = button(`${i.myVote === n ? '✔ ' : ''}${o} · ${i.counts[n]} (${pct}%)`, `tm-option${i.myVote === n ? ' mine' : ''}`, () => api('/api/team/change', { op: 'vote', type, id: i.id, choice: n }).then(() => loadList()).catch(fail));
        row.style.setProperty('--w', `${pct}%`);
        row.disabled = i.closed;
        box.append(row);
      });
      box.append(el('div', `${total} vote${total === 1 ? '' : 's'}${d.closes ? ` · ${i.closed ? 'closed' : `closes ${fmtDT(d.closes)}`}` : ''}`, 'small muted'));
      li.append(box);
    }
    // footer
    const foot = el('div', '', 'tm-foot');
    foot.append(el('span', `${i.by} · ${when(i.at)}${i.updated ? ' (changed)' : ''}`, 'muted small'));
    if (t.votes === 'up') foot.append(button(`👍 ${i.ups}`, i.myVote ? 'chip active' : 'chip', () => api('/api/team/change', { op: 'vote', type, id: i.id }).then(() => loadList()).catch(fail)));
    if (t.reads) foot.append(el('span', `👀 read by ${i.readCount}${i.readBy ? `: ${i.readBy.join(', ')}` : ''}`, 'muted small'));
    if (t.statuses && t.rights.manage) {
      const sel = el('select');
      sel.setAttribute('aria-label', 'Status');
      for (const s of t.statuses) { const o = el('option', s); o.value = s; sel.append(o); }
      sel.value = i.status;
      sel.addEventListener('change', () => api('/api/team/change', { op: 'status', type, id: i.id, status: sel.value }).then((x) => { toast(x.message, true); loadList(); }).catch(fail));
      foot.append(sel);
    }
    if (i.canEdit) {
      foot.append(button('Edit', 'link small', () => { editing = i; drawForm(); $('tmForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
      foot.append(button('Remove', 'link small', () => { if (confirm('Remove this?')) api('/api/team/change', { op: 'remove', type, id: i.id }).then(() => loadList()).catch(fail); }));
    }
    li.append(foot);
    return li;
  }

  function wireTeam() {
    $('tmForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const b = $('tmForm').querySelector('button[type=submit]');
      b.disabled = true;
      api('/api/team/change', { op: editing ? 'edit' : 'add', type, id: editing ? editing.id : undefined, data: readForm() })
        .then((r) => { toast(r.message, true); editing = null; drawForm(); return loadList(); })
        .catch(fail)
        .finally(() => { b.disabled = false; });
    });
    $('tmSearch').addEventListener('input', () => loadList().catch(fail));
    $('tmExport').addEventListener('click', async () => {
      const r = await api(`/api/team/list?type=${type}`);
      const t = types[type];
      const cols = ['by', 'at', 'status', ...t.fields.map((f) => f[0])];
      const esc = (v) => `"${String(v === null || v === undefined ? '' : Array.isArray(v) ? v.join('; ') : v).replace(/"/g, '""')}"`;
      const rows = [cols.join(','), ...r.items.map((i) => cols.map((c) => esc(c === 'by' ? i.by : c === 'at' ? new Date(i.at).toISOString() : c === 'status' ? i.status : (t.fields.find((f) => f[0] === c)[2] === 'datetime' && i.data[c] ? new Date(i.data[c]).toISOString() : i.data[c]))).join(','))];
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
      a.download = `${type}.csv`;
      a.click();
    });
  }

  // ================================================================ Toolbox

  function wireToolbox() {
    // Discord timestamps
    const tsOut = () => {
      const v = $('tbTsWhen').value;
      const sec = Math.floor((v ? new Date(v) : new Date()).getTime() / 1000);
      const styles = [['t', 'Time'], ['T', 'Time with seconds'], ['d', 'Short date'], ['D', 'Long date'], ['f', 'Date and time'], ['F', 'Full'], ['R', 'Relative ("in 2 hours")']];
      $('tbTsList').replaceChildren(...styles.map(([s, name]) => {
        const li = el('li');
        const code = `<t:${sec}:${s}>`;
        li.append(el('code', code), el('span', ` ${name}`, 'muted small'), button('Copy', 'link small', () => copy(code)));
        return li;
      }));
    };
    $('tbTsWhen').value = toLocalInput(Date.now() + 3_600_000);
    $('tbTsWhen').addEventListener('input', tsOut);
    tsOut();

    // Discord text preview
    const md = () => {
      const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const lines = esc($('tbMd').value).split('\n').map((l) => {
        let x = l;
        let wrap = null;
        if (/^### /.test(x)) { wrap = 'h5'; x = x.slice(4); } else if (/^## /.test(x)) { wrap = 'h4'; x = x.slice(3); } else if (/^# /.test(x)) { wrap = 'h3'; x = x.slice(2); } else if (/^-# /.test(x)) { wrap = 'small'; x = x.slice(3); }
        x = x.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/_(.+?)_/g, '<i>$1</i>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/\|\|(.+?)\|\|/g, '<span class="spoiler">$1</span>');
        if (/^&gt; /.test(x)) x = `<span class="quote">${x.slice(5)}</span>`;
        return wrap ? `<${wrap}>${x}</${wrap}>` : x;
      });
      // Safe: every character the person typed is escaped above; only our own tags are added.
      $('tbMdOut').innerHTML = lines.join('<br>');
      const n = $('tbMd').value.length;
      $('tbMdCount').textContent = `${n} characters · ${$('tbMd').value.trim() ? $('tbMd').value.trim().split(/\s+/).length : 0} words · ${n > 2000 ? '⚠️ over the 2,000 limit for a normal message' : n > 1800 ? 'close to the 2,000 limit' : 'fits in one message'}`;
    };
    $('tbMd').addEventListener('input', md);
    md();

    // colours
    const col = () => {
      const hex = $('tbColor').value;
      const n = parseInt(hex.slice(1), 16);
      $('tbColorOut').textContent = `${hex.toUpperCase()} · rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}) · decimal ${n} · Roblox Color3.fromRGB(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
    };
    $('tbColor').addEventListener('input', col);
    col();

    // random picker and teams
    const names = () => $('tbNames').value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    const rand = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
    $('tbPick').addEventListener('click', () => {
      const list = names();
      if (!list.length) return toast('Type some names first.', false);
      const count = Math.max(1, Math.min(list.length, Number($('tbPickCount').value) || 1));
      const pool = [...list];
      const won = [];
      for (let i = 0; i < count; i += 1) won.push(pool.splice(rand(pool.length), 1)[0]);
      $('tbPickOut').textContent = `🎉 ${won.join(', ')}`;
    });
    $('tbTeams').addEventListener('click', () => {
      const list = names();
      const n = Math.max(2, Math.min(20, Number($('tbTeamCount').value) || 2));
      if (list.length < n) return toast(`Type at least ${n} names.`, false);
      const pool = [...list];
      for (let i = pool.length - 1; i > 0; i -= 1) { const j = rand(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      const teams = Array.from({ length: n }, () => []);
      pool.forEach((p, i) => teams[i % n].push(p));
      $('tbPickOut').textContent = teams.map((t, i) => `Team ${i + 1}: ${t.join(', ')}`).join('\n');
    });
    $('tbCoin').addEventListener('click', () => { $('tbLuckOut').textContent = rand(2) ? '🪙 Heads' : '🪙 Tails'; });
    $('tbDice').addEventListener('click', () => { const s = Math.max(2, Math.min(1000, Number($('tbSides').value) || 6)); $('tbLuckOut').textContent = `🎲 ${rand(s) + 1} (out of ${s})`; });

    // time zones
    const zones = ['Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Sao_Paulo', 'Asia/Manila', 'Asia/Tokyo', 'Australia/Sydney'];
    const tz = () => {
      const v = $('tbTzWhen').value;
      const t = v ? new Date(v) : new Date();
      $('tbTzList').replaceChildren(...zones.map((z) => el('li', `${z.split('/').pop().replace('_', ' ')}: ${t.toLocaleString('en-GB', { timeZone: z, weekday: 'short', hour: '2-digit', minute: '2-digit' })}`)));
    };
    $('tbTzWhen').value = toLocalInput(Date.now());
    $('tbTzWhen').addEventListener('input', tz);
    tz();

    // QR code
    $('tbQrGo').addEventListener('click', () => {
      const t = $('tbQrText').value.trim();
      if (!t) return toast('Type a link or some text.', false);
      $('tbQrImg').src = `/api/tools/qr?text=${encodeURIComponent(t)}`;
      $('tbQrImg').hidden = false;
    });

    // points calculator
    const pts = () => {
      const have = Number($('tbPtsHave').value) || 0;
      const need = Number($('tbPtsNeed').value) || 0;
      const per = Number($('tbPtsPer').value) || 1;
      const left = Math.max(0, need - have);
      $('tbPtsOut').textContent = left ? `${num(left)} points to go: about ${num(Math.ceil(left / per))} orders.` : '🎉 Enough points already.';
    };
    for (const id of ['tbPtsHave', 'tbPtsNeed', 'tbPtsPer']) $(id).addEventListener('input', pts);
    pts();

    // Robux after Roblox's cut
    const rbx = () => {
      const price = Number($('tbRbx').value) || 0;
      const kind = $('tbRbxKind').value;
      const keep = kind === 'sale' ? 0.7 : kind === 'premium' ? 1 : 0.3;
      $('tbRbxOut').textContent = kind === 'want'
        ? `To get R$ ${num(price)} after the 30% cut, charge R$ ${num(Math.ceil(price / 0.7))}.`
        : `You get R$ ${num(Math.floor(price * keep))}${kind === 'sale' ? ' (Roblox keeps 30%).' : kind === 'resale' ? ' (30% for limited resales).' : '.'}`;
    };
    $('tbRbx').addEventListener('input', rbx);
    $('tbRbxKind').addEventListener('change', rbx);
    rbx();

    // username <-> ID
    $('tbUserForm').addEventListener('submit', (e) => {
      e.preventDefault();
      api(`/api/tools/user?q=${encodeURIComponent($('tbUser').value)}`).then((u) => {
        $('tbUserOut').textContent = `@${u.name}${u.displayName && u.displayName !== u.name ? ` (${u.displayName})` : ''} · ID ${u.id}`;
      }).catch((err) => { $('tbUserOut').textContent = err.message; });
    });

    // codes
    $('tbCodes').addEventListener('click', () => {
      const n = Math.max(1, Math.min(200, Number($('tbCodeCount').value) || 10));
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const one = () => Array.from({ length: 8 }, () => chars[rand(chars.length)]).join('').replace(/^(.{4})/, '$1-');
      $('tbCodeOut').value = Array.from({ length: n }, one).join('\n');
    });

    // days between
    const between = () => {
      const a = $('tbDayA').value;
      const b = $('tbDayB').value;
      if (!a || !b) { $('tbDayOut').textContent = ''; return; }
      const d = Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
      $('tbDayOut').textContent = `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} (${Math.floor(Math.abs(d) / 7)} weeks and ${Math.abs(d) % 7} days)`;
    };
    $('tbDayA').addEventListener('input', between);
    $('tbDayB').addEventListener('input', between);

    // stopwatch
    let swStart = 0;
    let swRun = false;
    let swHeld = 0;
    let swTimer = null;
    const swShow = () => {
      const ms = swHeld + (swRun ? Date.now() - swStart : 0);
      const h = Math.floor(ms / 3_600_000);
      const m = Math.floor((ms % 3_600_000) / 60_000);
      const s = Math.floor((ms % 60_000) / 1000);
      $('tbSw').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    };
    $('tbSwGo').addEventListener('click', () => {
      if (swRun) { swHeld += Date.now() - swStart; swRun = false; clearInterval(swTimer); $('tbSwGo').textContent = 'Start'; } else { swStart = Date.now(); swRun = true; swTimer = setInterval(swShow, 500); $('tbSwGo').textContent = 'Pause'; }
      swShow();
    });
    $('tbSwReset').addEventListener('click', () => { swHeld = 0; swStart = Date.now(); swShow(); });

    // timer with a beep
    let tmTimer = null;
    $('tbTimerGo').addEventListener('click', () => {
      clearInterval(tmTimer);
      const end = Date.now() + (Number($('tbTimerMin').value) || 5) * 60_000;
      const show = () => {
        const left = Math.max(0, end - Date.now());
        $('tbTimer').textContent = `${String(Math.floor(left / 60_000)).padStart(2, '0')}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, '0')}`;
        if (!left) {
          clearInterval(tmTimer);
          try { const a = new AudioContext(); const o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); setTimeout(() => { o.stop(); a.close(); }, 700); } catch { /* no sound */ }
          toast('⏰ Time\'s up!', true);
        }
      };
      show();
      tmTimer = setInterval(show, 500);
    });
    $('tbTimerStop').addEventListener('click', () => { clearInterval(tmTimer); $('tbTimer').textContent = '00:00'; });
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied.', true); } catch { toast(text, true); }
  }

  // ================================================================ Analytics

  async function loadAnalytics() {
    const r = await api(`/api/analytics?days=${$('anDays').value}`);
    const short = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    $('anFacts').replaceChildren(...[
      ['Dashboard actions', num(r.total)],
      ['Logins', num(r.logins.reduce((a, b) => a + b.count, 0))],
      ['Failed logins', num(r.failedLogins)],
      ['Busiest person', r.people[0] ? `${r.people[0].name} (${r.people[0].count})` : '–'],
    ].flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
    bars($('anPerDay'), r.perDay.map((x) => ({ label: short(x.day), count: x.count })), { suffix: ' actions', every: Math.ceil(r.perDay.length / 10) });
    bars($('anLogins'), r.logins.map((x) => ({ label: short(x.day), count: x.count })), { suffix: ' logins', every: Math.ceil(r.logins.length / 10) });
    const listOf = (box, items, empty) => fillList($(box), items, (x) => { const li = el('li'); li.append(el('span', x.name), el('strong', ` ${num(x.count)}`)); return li; }, empty);
    listOf('anKinds', r.kinds, 'Nothing yet.');
    listOf('anPeople', r.people, 'Nothing yet.');
    listOf('anReasons', r.reasons, 'No reasons found in the log yet.');
    // heat
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const max = Math.max(1, ...r.heat.flat());
    const table = el('table', '', 'heat-table');
    const head = el('tr');
    head.append(el('th', ''));
    for (let h = 0; h < 24; h += 1) head.append(el('th', h % 3 === 0 ? String(h) : ''));
    table.append(head);
    r.heat.forEach((row, d) => {
      const tr = el('tr');
      tr.append(el('th', days[d]));
      row.forEach((v, h) => { const td = el('td'); td.title = `${days[d]} ${String(h).padStart(2, '0')}:00: ${v} actions`; td.style.setProperty('--heat', (v / max).toFixed(2)); tr.append(td); });
      table.append(tr);
    });
    $('anHeat').replaceChildren(table);
    if (r.growth.length) {
      bars($('anGroup'), r.growth.filter((g) => g.group).map((g) => ({ label: short(g.day), count: g.group })), { suffix: ' group members', every: Math.ceil(r.growth.length / 8) });
      bars($('anDiscord'), r.growth.filter((g) => g.discord).map((g) => ({ label: short(g.day), count: g.discord })), { suffix: ' Discord members', every: Math.ceil(r.growth.length / 8) });
    } else {
      $('anGroup').replaceChildren(el('p', 'Turn on the "Player count history" add-on: it notes your group and Discord member counts once a day.', 'muted small'));
      $('anDiscord').replaceChildren();
    }
  }

  // ================================================================ home summary and badge

  async function refreshBadge() {
    const r = await api('/api/team/summary').catch(() => null);
    if (!r) return;
    const b = document.querySelector('#nav button[data-page="teamspace"]');
    if (b) {
      let badge = b.querySelector('.nav-badge');
      const n = r.unread + r.waiting;
      if (!n) { if (badge) badge.remove(); badge = null; }
      else if (!badge) { badge = el('span', '', 'nav-badge'); b.append(badge); }
      if (badge) badge.textContent = String(n);
      if (badge) badge.title = `${r.unread} unread notice${r.unread === 1 ? '' : 's'}, ${r.waiting} waiting for an admin`;
    }
    const home = document.querySelector('.page[data-page="overview"]');
    let card = document.getElementById('teamSummary');
    const parts = [];
    if (r.unread) parts.push(`📌 ${r.unread} unread notice${r.unread === 1 ? '' : 's'}`);
    if (r.waiting) parts.push(`🙋 ${r.waiting} waiting for an admin`);
    if (r.next) parts.push(`⏳ ${r.next.title} ${untilText(r.next.when)}`);
    if (!parts.length) { if (card) card.remove(); return; }
    if (!card && home) {
      card = button('', 'team-summary', () => showPage('teamspace'));
      card.id = 'teamSummary';
      home.prepend(card);
    }
    if (card) card.textContent = `${parts.join(' · ')}  ›`;
  }

  // ================================================================ visits

  const wired = new Set();
  async function visit(page) {
    if (page === 'teamspace') {
      if (!wired.has('team')) { wired.add('team'); wireTeam(); }
      await loadTypes();
      await loadList();
    }
    if (page === 'toolbox' && !wired.has('toolbox')) { wired.add('toolbox'); wireToolbox(); }
    if (page === 'analytics') {
      if (!wired.has('analytics')) { wired.add('analytics'); $('anDays').addEventListener('change', () => loadAnalytics().catch(fail)); }
      await loadAnalytics();
    }
    if (page === 'overview') refreshBadge();
  }

  // refresh the badge when someone logs in, then every 2 minutes
  let badgeFor = null;
  setInterval(() => {
    const who = typeof me !== 'undefined' && me ? me.name : null;
    if (who && who !== badgeFor) { badgeFor = who; refreshBadge(); }
    if (!who) badgeFor = null;
  }, 1000);
  setInterval(() => { if (typeof me !== 'undefined' && me) refreshBadge(); }, 120_000);
  /** Opens Team space on one list (used by Search). */
  function open(wantType) {
    type = wantType;
    group = null;
    showPage('teamspace');
    setTimeout(() => { if (types[wantType]) { group = types[wantType].group; type = wantType; drawTabs(); loadList().catch(fail); } }, 400);
  }
  window.TEAM = { visit, refreshBadge, open };
})();
