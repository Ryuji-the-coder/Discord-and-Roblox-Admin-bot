'use strict';

/* v42 pages and cards: System, Game editors, Cafe, Handbook & feedback, moderation tools,
   embed builder, evidence, view-only accounts, phone logins. Uses the helpers in app.js. */

(() => {
  const post = (path, body) => api(path, body);
  const fail = (err) => toast(err.message, false);
  const bars = (box, items, opts) => (window.FEATURES && window.FEATURES.bars ? window.FEATURES.bars(box, items, opts) : box.replaceChildren(el('p', 'Chart unavailable.', 'muted small')));
  const mb = (b) => `${Math.round((b / 1048576) * 10) / 10} MB`;
  const loaded = new Set();
  const button = (label, cls, fn) => {
    const b = el('button', label, cls);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const busy = async (b, fn) => {
    b.disabled = true;
    try { await fn(); } catch (err) { fail(err); } finally { b.disabled = false; }
  };

  // ---------------------------------------------------------------- System

  async function loadChecks() {
    const r = await api('/api/sys/checkup');
    fillList($('sysChecks'), r.checks, (c) => {
      const li = el('li', '', c.ok ? 'check-ok' : 'check-bad');
      li.append(el('strong', `${c.ok ? '✅' : '❌'} ${c.area}: `), document.createTextNode(c.text));
      if (c.fix) li.append(el('div', `How to fix: ${c.fix}`, 'small'));
      return li;
    }, 'Nothing to check.');
  }

  async function loadVersions() {
    const r = await api('/api/sys/versions');
    const u = r.lastUpdate;
    const upd = !u ? '' : u.state === 'done' ? ` Last update: ${u.from || '?'} → ${u.to} worked.` : u.state === 'rolledback' ? ` ⚠️ The update to ${u.to} couldn't start${u.error ? ` (${u.error})` : ''}, so the bot went back to ${u.from}.` : u.state === 'starting' ? ` The update to ${u.to} is still starting${u.tries ? ` (try ${u.tries})` : ''}${u.error ? `: ${u.error}` : ''}.` : '';
    const how = r.runsBy === 'launchd' ? ' Starts by itself (Mac automatic start).' : r.runsBy === 'docker' ? ' Runs in Docker.' : r.runsBy === 'none' ? ' Started by hand: restarts open a new copy in the background.' : '';
    $('sysVersion').textContent = `Running version ${r.version || '?'} (dashboard ${r.dashboard}).${how}${upd}`;
    $('updCopies').replaceChildren(...(r.copies.length ? r.copies.map((c) => { const o = el('option', c.replace(/^code-/, 'Saved ').replace(/T(\d\d)-(\d\d)-(\d\d)$/, ' at $1:$2')); o.value = c; return o; }) : [el('option', 'No saved versions yet')]));
    $('updRollback').disabled = !r.copies.length;
  }

  async function loadStorage(r) {
    const s = r || (await api('/api/sys/storage'));
    const free = s.disk ? `${Math.round((s.disk.free / 1073741824) * 10) / 10} GB free of ${Math.round(s.disk.total / 1073741824)} GB` : 'unknown';
    $('stoSummary').replaceChildren(...[
      `Disk: ${free}`,
      `Bot data: ${mb(s.dataTotal)}`,
      `Log: ${mb(s.logs.bytes)}`,
      `Backups: ${mb(s.backups.bytes)} (${s.backupCount})`,
      `Packages (node_modules): ${mb(s.nodeModules)}`,
    ].map((t) => el('li', t)));
    $('stoFiles').replaceChildren(...s.data.map((f) => el('li', `${f.name}: ${mb(f.bytes)}${f.files > 1 ? ` (${f.files} files)` : ''}`)));
  }

  async function loadSettings() {
    const r = await api('/api/sys/settings');
    const box = $('setList');
    box.replaceChildren();
    for (const s of r.settings) {
      const row = el('label', '', 'field setting-row');
      row.append(el('span', s.key, 'setting-key'));
      const input = el('input');
      input.dataset.key = s.key;
      input.dataset.orig = s.value;
      input.value = s.value;
      input.autocomplete = 'off';
      input.spellcheck = false;
      if (s.secret) {
        input.type = 'password';
        input.placeholder = s.set ? '•••••••• (set: leave empty to keep it)' : 'Not set';
        input.autocomplete = 'new-password';
      }
      row.append(input);
      if (s.notes) row.append(el('span', s.notes, 'muted small'));
      box.append(row);
    }
  }

  async function loadLog() {
    const r = await api(`/api/sys/log?only=${encodeURIComponent($('logOnly').value)}&q=${encodeURIComponent($('logQ').value)}`);
    if (!r.exists) { fillList($('logList'), [], () => null, 'No log file yet. It\'s made when the bot runs with automatic start.'); return; }
    fillList($('logList'), r.entries, (e) => {
      const li = el('li', '', `log-${e.level}`);
      li.append(el('code', e.line));
      if (e.plain) li.append(el('div', `💡 ${e.plain}`, 'small'));
      return li;
    }, 'No problems in the log. 🎉');
  }

  let updFile = null;
  let updOlder = ''; // v52.1: a warning when the file is older than what's installed
  async function sendUpdate(step, password = '') {
    const headers = { 'Content-Type': 'application/octet-stream', 'X-Dashboard': '1', 'X-Update-Step': step };
    if (password) headers['X-Confirm-Password'] = encodeURIComponent(password);
    const res = await fetch('/api/botupdate', { method: 'POST', credentials: 'same-origin', headers, body: updFile });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  }
  // v49.1: waits up to 5 minutes (installing packages can be slow), then says what happened
  function waitForRestart(expectVersion = '') {
    toast('Restarting… this page reconnects by itself.', true);
    let tries = 0;
    let warned = false;
    const t = setInterval(async () => {
      tries += 1;
      try {
        const r = await fetch('/api/branding', { credentials: 'same-origin' });
        if (r.ok && tries > 3) {
          clearInterval(t);
          let v = null;
          try { v = await (await fetch('/api/sys/versions', { credentials: 'same-origin', headers: { 'X-Dashboard': '1' } })).json(); } catch { v = null; }
          const u = v && v.lastUpdate;
          if (u && u.state === 'rolledback' && expectVersion && u.to === expectVersion) {
            alert(`The update to ${u.to} couldn't start${u.error ? `: ${u.error}` : ''}.\n\nThe bot went back to ${u.from} by itself, so it's still working. Send this message to Claude.`);
          } else if (v && expectVersion && v.version && v.version !== expectVersion) {
            alert(`The bot is back, but it's still on version ${v.version} (not ${expectVersion}). Send this message to Claude.`);
          }
          location.reload();
          return;
        }
      } catch { /* still restarting */ }
      if (tries === 30 && !warned) {
        warned = true;
        toast("Still restarting… (installing packages can take a few minutes). If it doesn't come back: on the Mac, double-click Show bot messages.command; on the NAS, open Container Manager > Container > the bot > Log.", false);
      }
      if (tries > 100) {
        clearInterval(t);
        toast("The bot hasn't come back after 5 minutes. On the Mac, double-click Start bot automatically.command. On the NAS, start the project in Container Manager. Then refresh this page.", false);
      }
    }, 3000);
  }

  function wireSystem() {
    $('sysCheck').addEventListener('click', (e) => busy(e.target, loadChecks));
    $('sysRestart').addEventListener('click', (e) => {
      if (!confirm('Restart the bot now? It takes about 20 seconds.')) return;
      busy(e.target, async () => { const r = await post('/api/sys/versions', { op: 'restart' }); toast(r.message, true); waitForRestart(); });
    });
    $('updFile').addEventListener('change', async () => {
      updFile = $('updFile').files[0] || null;
      $('updGo').hidden = true;
      $('updInfo').textContent = '';
      if (!updFile) return;
      $('updInfo').textContent = 'Checking the file…';
      try {
        const r = await sendUpdate('check');
        updOlder = r.older ? `This is version ${r.version}, which is OLDER than the one you have (${r.currentVersion}). Installing it takes away newer features and fixes.` : '';
        $('updInfo').textContent = `${updOlder ? `⚠️ ${updOlder} ` : ''}This is version ${r.version || '?'}${r.dashboardVersion ? ` (dashboard ${r.dashboardVersion})` : ''}. You have ${r.currentVersion || '?'}. ${r.files} files.${r.needsInstall ? ' It needs new packages, which are installed for you (this can take a few minutes).' : ''}`;
        $('updGo').hidden = false;
      } catch (err) {
        $('updInfo').textContent = err.message;
      }
    });
    $('updApply').addEventListener('click', (e) => {
      if (updOlder && !confirm(`${updOlder}\n\nInstall it anyway?`)) return;
      const pw = prompt('Type your password to install the update:');
      if (!pw) return;
      busy(e.target, async () => { const r = await sendUpdate('apply', pw); toast(r.message, true); waitForRestart(r.version || ''); });
    });
    $('updRollback').addEventListener('click', (e) => {
      const name = $('updCopies').value;
      if (!name || !confirm('Go back to this saved version? The bot restarts.')) return;
      const pw = prompt('Type your password:');
      if (!pw) return;
      busy(e.target, async () => { const r = await post('/api/sys/versions', { op: 'rollback', name, password: pw }); toast(r.message, true); waitForRestart(); });
    });
    for (const b of document.querySelectorAll('[data-clean]')) {
      b.addEventListener('click', () => busy(b, async () => { const r = await post('/api/sys/storage', { clean: b.dataset.clean }); toast(r.message, true); loadStorage(r.storage); }));
    }
    $('setSave').addEventListener('click', (e) => busy(e.target, async () => {
      const changes = {};
      for (const i of $('setList').querySelectorAll('input[data-key]')) {
        if (i.type === 'password' ? i.value !== '' : i.value !== i.dataset.orig) changes[i.dataset.key] = i.value;
      }
      if (!Object.keys(changes).length) throw new Error('Nothing changed.');
      if (!$('setPassword').value) throw new Error('Type your password to save.');
      const r = await post('/api/sys/settings', { changes, password: $('setPassword').value, restart: $('setRestart').checked });
      $('setPassword').value = '';
      toast(r.message, true);
      if ($('setRestart').checked) waitForRestart();
      else loadSettings();
    }));
    $('logForm').addEventListener('submit', (e) => { e.preventDefault(); loadLog().catch(fail); });
  }

  // ---------------------------------------------------------------- Game editors

  async function loadGameTools() {
    const jobs = [];
    if (can('quiz') || can('accounts')) {
      jobs.push(api('/api/gt/quiz').then((r) => {
        const q = r.quiz;
        if (q) {
          $('qzPass').value = q.passMark;
          $('qzPer').value = q.perQuiz;
          $('qzMode').value = q.mode;
          $('qzQuestions').value = q.questions.map((x) => [x.q, x.a, ...x.wrong].join(' | ')).join('\n');
        }
      }));
    }
    if (can('accounts')) jobs.push(api('/api/gt/rankshop').then((r) => { if (r.rankshop) $('gtRankList').value = r.rankshop.rewards.map((x) => `${x.Rank} = ${x.Cost}`).join('\n'); }));
    jobs.push(api('/api/gt/menu').then((r) => { if (r.menu) $('mnList').value = r.menu.items.map((i) => [i.name, i.price ?? '', i.category].join(' | ').replace(/( \| )+$/, '')).join('\n'); }));
    if (can('lists')) jobs.push(loadLeaderboard().catch((err) => { $('lbSeason').textContent = err.message; }));
    await Promise.all(jobs);
  }

  async function loadLeaderboard() {
    const r = await api('/api/gt/leaderboard');
    $('lbSeason').textContent = r.season ? `${r.season.name}, started ${day(r.season.started)}.` : 'No season yet: start one to count points earned from that day.';
    fillList($('lbList'), r.top, (p) => el('li', `${p.name}: ${num(p.points)}`), r.season ? 'Nobody has earned points this season yet.' : 'Start a season to see the leaderboard.');
  }

  async function loadScripts() {
    const r = await api('/api/gt/scripts');
    const box = $('scList');
    box.replaceChildren();
    for (const g of r.games) {
      const card = el('div', '', 'script-game');
      card.append(el('strong', `${g.name}`));
      if (!g.reporting) { card.append(el('p', 'No servers open right now (or GameModeration is missing), so it can\'t check.', 'muted small')); box.append(card); continue; }
      if (g.oldModeration) { card.append(el('p', '⚠️ This game has an old GameModeration. Update it first: the newer one reports the other scripts.', 'warn-text small')); box.append(card); continue; }
      const ul = el('ul', '', 'list compact');
      for (const s of g.scripts) {
        if (s.have === null) continue;
        ul.append(el('li', `${s.old ? '⚠️' : '✅'} ${s.name}: version ${s.have}${s.old ? ` (newest is ${s.newest}: update it)` : ''}`));
      }
      const missing = g.scripts.filter((s) => s.have === null).map((s) => s.name);
      card.append(ul, el('p', missing.length ? `Not in this game: ${missing.join(', ')} (fine if you don't use them here).` : '', 'muted small'));
      box.append(card);
    }
    if (!r.games.length) box.append(el('p', 'Set up your games in settings first.', 'muted'));
  }

  function wireGameTools() {
    $('qzSave').addEventListener('click', (e) => busy(e.target, async () => {
      const r = await post('/api/gt/quiz', { passMark: Number($('qzPass').value), perQuiz: Number($('qzPer').value), mode: $('qzMode').value, questions: $('qzQuestions').value });
      toast(r.message, true);
    }));
    $('qzOff').addEventListener('click', (e) => { if (confirm('Go back to the questions and settings inside the game?')) busy(e.target, async () => { const r = await post('/api/gt/quiz', { op: 'off' }); toast(r.message, true); }); });
    $('rsSave').addEventListener('click', (e) => busy(e.target, async () => { const r = await post('/api/gt/rankshop', { rewards: $('gtRankList').value }); toast(r.message, true); }));
    $('mnSave').addEventListener('click', (e) => busy(e.target, async () => { const r = await post('/api/gt/menu', { items: $('mnList').value }); toast(r.message, true); }));
    $('gtPointsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = Number($('ptAmount').value);
      if (!confirm(`${amount > 0 ? 'Give' : 'Take'} ${Math.abs(amount)} points ${amount > 0 ? 'to' : 'from'} ${$('ptUser').value}?`)) return;
      busy(e.submitter || $('gtPointsForm').querySelector('button'), async () => { const r = await post('/api/gt/points', { user: $('ptUser').value, amount, reason: $('ptReason').value }); toast(r.message, true); });
    });
    $('lbNew').addEventListener('click', (e) => {
      if (!confirm('Start a new season? The leaderboard starts again from 0. Nobody loses the points they have.')) return;
      busy(e.target, async () => { const r = await post('/api/gt/leaderboard', { name: $('lbName').value }); toast(r.message, true); $('lbName').value = ''; loadLeaderboard(); });
    });
    $('scCheck').addEventListener('click', (e) => busy(e.target, loadScripts));
  }

  // ---------------------------------------------------------------- Cafe

  async function loadCafe() {
    const r = await api(`/api/cafe/stats?days=${$('cfDays').value}`);
    const s = r.summary;
    $('cfNote').textContent = r.error ? r.error : !r.on ? 'No order numbers yet: put the CafeStats script in your cafe game (see the game files). Player numbers need the "Player count history" add-on.' : '';
    $('cfFacts').replaceChildren(...[
      ['Orders', num(s.orders)],
      ['Busiest hour (UTC)', s.busiestHour === null ? '–' : `${String(s.busiestHour).padStart(2, '0')}:00`],
      ['Average rating', s.average === null ? '–' : `${s.average} ⭐ (${num(s.rated)} ratings)`],
      ['Most players at once', num(r.players.peak)],
      ['Top staff', s.topStaff.slice(0, 3).map((t) => `${t.name} (${t.orders})`).join(', ') || '–'],
    ].flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
    // players over time: one bar per 2 hours (or per day for 30 days)
    const pts = r.players.points;
    const bucket = Number($('cfDays').value) >= 30 ? 86_400_000 : Number($('cfDays').value) >= 7 ? 6 * 3_600_000 : 3_600_000;
    const groups = new Map();
    for (const p of pts) {
      const k = Math.floor(p.t / bucket) * bucket;
      groups.set(k, Math.max(groups.get(k) || 0, p.n));
    }
    const fmt = (t) => (bucket >= 86_400_000 ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit' }));
    if (!r.playerHistory && !pts.length) $('cfPlayers').replaceChildren(el('p', 'Turn on the "Player count history" add-on to start counting.', 'muted small'));
    else bars($('cfPlayers'), [...groups.entries()].map(([t, n]) => ({ label: fmt(t), count: n })), { suffix: ' players (most at once)' });
    // busiest times heat map
    const heat = $('cfHeat');
    heat.replaceChildren();
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const max = Math.max(1, ...r.players.hours.flat().filter((x) => x !== null));
    const table = el('table', '', 'heat-table');
    const head = el('tr');
    head.append(el('th', ''));
    for (let h = 0; h < 24; h += 1) head.append(el('th', h % 3 === 0 ? String(h) : ''));
    table.append(head);
    r.players.hours.forEach((row, d) => {
      const tr = el('tr');
      tr.append(el('th', days[d]));
      row.forEach((v, h) => {
        const td = el('td');
        td.title = `${days[d]} ${String(h).padStart(2, '0')}:00: ${v === null ? 'no data' : `${v} players on average`}`;
        td.style.setProperty('--heat', v === null ? 0 : (v / max).toFixed(2));
        tr.append(td);
      });
      table.append(tr);
    });
    heat.append(table);
    bars($('cfHours'), s.hours.map((n, h) => ({ label: String(h).padStart(2, '0'), count: n })), { suffix: ' orders', every: 3 });
    const st = $('cfStars');
    st.replaceChildren();
    for (let i = 4; i >= 0; i -= 1) {
      const row = el('div', '', 'star-row');
      const pct = s.rated ? Math.round((s.stars[i] / s.rated) * 100) : 0;
      row.append(el('span', `${'⭐'.repeat(i + 1)}`), el('span', '', 'star-bar'), el('span', `${s.stars[i]}`));
      row.children[1].style.setProperty('--w', `${pct}%`);
      st.append(row);
    }
    drawGoals(r.goals);
    await loadMistakes().catch(() => {});
  }

  let metrics = {};
  function drawGoals(goals) {
    fillList($('glList'), goals, (g) => {
      const li = el('li');
      li.append(el('strong', g.name), el('div', `${num(g.value)} / ${num(g.target)} ${g.label.toLowerCase()} (${g.period === 'week' ? 'this week' : 'this month'})`, 'small'));
      const bar = el('div', '', 'progress');
      const fill = el('div', '', 'progress-fill');
      fill.style.width = `${g.percent}%`;
      bar.append(fill);
      li.append(bar);
      if (can('accounts')) li.append(button('Remove', 'link small', () => post('/api/cafe/goals', { op: 'remove', id: g.id }).then((x) => drawGoals(x.goals)).catch(fail)));
      return li;
    }, 'No goals yet.');
  }

  async function loadMistakes() {
    const r = await api('/api/cafe/mistakes');
    $('mkTop').textContent = r.byStaff.length ? `Last 30 days: ${r.byStaff.slice(0, 5).map((x) => `${x.staff} (${x.count})`).join(', ')}` : '';
    fillList($('mkList'), r.mistakes.slice(0, 50), (m) => {
      const li = el('li');
      li.append(el('strong', `${m.staff}: `), document.createTextNode(`${m.kind}. ${m.what}`), el('span', ` · ${when(m.at)} by ${m.by}`, 'muted small'));
      if (can('host') || can('strikes')) li.append(button('Remove', 'link small', () => post('/api/cafe/mistakes', { op: 'remove', id: m.id }).then(loadMistakes).catch(fail)));
      return li;
    }, 'No mistakes logged.');
  }

  function wireCafe() {
    $('cfLoad').addEventListener('click', (e) => busy(e.target, loadCafe));
    $('cfDays').addEventListener('change', () => loadCafe().catch(fail));
    $('cfReport').addEventListener('click', (e) => busy(e.target, async () => { const r = await post('/api/cafe/report', {}); toast(r.message, true); }));
    $('glForm').addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('glForm').querySelector('button'), async () => {
        const r = await post('/api/cafe/goals', { name: $('glName').value, metric: $('glMetric').value, target: Number($('glTarget').value), period: $('glPeriod').value });
        toast(r.message, true);
        $('glName').value = '';
        $('glTarget').value = '';
        drawGoals(r.goals);
      });
    });
    $('mkForm').addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('mkForm').querySelector('button'), async () => {
        await post('/api/cafe/mistakes', { staff: $('mkStaff').value, kind: $('mkKind').value, what: $('mkWhat').value });
        $('mkWhat').value = '';
        toast('Logged.', true);
        loadMistakes();
      });
    });
  }

  async function loadGoalMetrics() {
    const r = await api('/api/cafe/goals');
    metrics = r.metrics;
    $('glMetric').replaceChildren(...Object.entries(metrics).map(([k, v]) => { const o = el('option', v); o.value = k; return o; }));
  }

  // ---------------------------------------------------------------- Handbook & feedback

  let hbPages = [];
  function drawHandbook() {
    const box = $('hbPages');
    box.replaceChildren();
    if (!hbPages.length) { box.append(el('p', can('accounts') ? 'No pages yet. Add the first one below.' : 'No pages yet.', 'muted')); return; }
    hbPages.forEach((p, i) => {
      const d = el('details', '', 'hb-page');
      d.append(el('summary', p.title));
      const body = el('div', '', 'hb-body');
      for (const para of p.body.split(/\n\s*\n/)) {
        const lines = para.split('\n');
        if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
          const ul = el('ul');
          for (const l of lines) ul.append(el('li', l.replace(/^\s*[-•]\s+/, '')));
          body.append(ul);
        } else body.append(el('p', para));
      }
      body.append(el('p', `Last changed ${day(p.updated)} by ${p.by}`, 'muted small'));
      if (can('accounts')) {
        const row = el('div', '', 'buttons');
        row.append(
          button('Edit', '', () => { $('hbId').value = p.id; $('hbTitle').value = p.title; $('hbBody').value = p.body; $('hbEdit').open = true; $('hbTitle').focus(); }),
          button('↑', '', () => post('/api/hr/handbook', { op: 'move', id: p.id, dir: 'up' }).then((r) => { hbPages = r.pages; drawHandbook(); }).catch(fail)),
          button('↓', '', () => post('/api/hr/handbook', { op: 'move', id: p.id, dir: 'down' }).then((r) => { hbPages = r.pages; drawHandbook(); }).catch(fail)),
          button('Delete', 'danger', () => { if (confirm(`Delete "${p.title}"?`)) post('/api/hr/handbook', { op: 'remove', id: p.id, title: p.title }).then((r) => { hbPages = r.pages; drawHandbook(); }).catch(fail); }),
        );
        body.append(row);
      }
      if (i === 0) d.open = true;
      d.append(body);
      box.append(d);
    });
  }

  let feedback = [];
  function drawFeedback() {
    const q = $('fbFilter').value.trim().toLowerCase();
    const list = feedback.filter((f) => !q || f.about.toLowerCase().includes(q) || f.from.toLowerCase().includes(q));
    fillList($('fbList'), list, (f) => {
      const li = el('li', '', `fb-${f.kind}`);
      li.append(el('strong', `${f.kind === 'praise' ? '👏' : f.kind === 'tip' ? '💡' : '⚠️'} About ${f.about}`), el('div', f.text), el('div', `${fbAdmin ? `From ${f.from} · ` : ''}${when(f.at)}`, 'muted small'));
      if (fbAdmin) li.append(button('Remove', 'link small', () => post('/api/hr/feedback', { op: 'remove', id: f.id }).then(loadFeedback).catch(fail)));
      return li;
    }, 'Nothing yet.');
  }
  let fbAdmin = false;
  async function loadFeedback() {
    const r = await api('/api/hr/feedback');
    feedback = r.feedback;
    fbAdmin = r.admin;
    $('fbListTitle').textContent = r.admin ? 'All feedback' : "Feedback you've sent";
    drawFeedback();
  }

  async function loadDemotions() {
    const r = await api(`/api/hr/demotions?days=${$('dmDays').value}`);
    fillList($('dmList'), r.people, (p) => {
      const li = el('li');
      li.append(el('strong', p.name), document.createTextNode(` ${p.roleName ? `(${p.roleName})` : ''}: nothing for ${r.days}+ days`));
      if (can('ranks')) {
        li.append(button('Demote one rank', 'warn small', () => {
          if (!confirm(`Demote ${p.name} by one rank?`)) return;
          api('/api/action', { action: 'demote', user: p.name, reason: `Inactive for ${r.days}+ days` }).then((x) => { toast(x.message || 'Done.', true); loadDemotions(); }).catch(fail);
        }));
        li.append(button('Open', 'link small', () => { showPage('players'); if (typeof lookup === 'function') lookup(p.name); }));
      }
      return li;
    }, `Nobody has been inactive for ${r.days} days. 🎉`);
  }

  function wireHandbook() {
    $('hbSave').addEventListener('click', (e) => busy(e.target, async () => {
      const r = await post('/api/hr/handbook', { id: $('hbId').value, title: $('hbTitle').value, body: $('hbBody').value });
      hbPages = r.pages;
      drawHandbook();
      toast('Saved.', true);
    }));
    $('hbNew').addEventListener('click', () => { $('hbId').value = ''; $('hbTitle').value = ''; $('hbBody').value = ''; $('hbTitle').focus(); });
    $('fbForm').addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('fbForm').querySelector('button'), async () => {
        const r = await post('/api/hr/feedback', { about: $('fbAbout').value, kind: $('fbKind').value, text: $('fbText').value });
        toast(r.message, true);
        $('fbText').value = '';
        loadFeedback();
      });
    });
    $('fbFilter').addEventListener('input', drawFeedback);
    $('dmLoad').addEventListener('click', (e) => busy(e.target, loadDemotions));
  }

  // ---------------------------------------------------------------- Moderation

  let templates = [];
  async function loadTemplates() {
    const r = await api('/api/mod/templates');
    templates = r.templates;
    const canEdit = can('gameban') || can('groupban') || can('strikes');
    fillList($('tpList'), templates, (t) => {
      const li = el('li');
      li.append(el('strong', t.name), el('span', ` · ${t.hours === 0 ? 'permanent' : t.hours >= 24 ? `${t.hours / 24} day${t.hours === 24 ? '' : 's'}` : `${t.hours} hour`} · ${t.reason}`, 'small'));
      if (canEdit) li.append(button('Remove', 'link small', () => post('/api/mod/templates', { op: 'remove', id: t.id }).then(loadTemplates).catch(fail)));
      return li;
    }, 'No templates yet.');
    drawTemplateChips();
  }
  function drawTemplateChips() {
    const box = $('tpChips');
    if (!box) return;
    box.replaceChildren();
    box.hidden = !templates.length;
    if (!templates.length) return;
    box.append(el('span', 'Templates: ', 'muted small'));
    for (const t of templates) {
      box.append(button(t.name, 'chip', () => {
        $('aReason').value = t.reason;
        if ($('aMessage')) $('aMessage').value = t.message || '';
        if ($('aHours')) $('aHours').value = String(t.hours);
        toast(`Filled in "${t.name}". Now press the button you want (e.g. Game ban).`, true);
      }));
    }
  }

  async function loadOffenders() {
    const r = await api('/api/mod/offenders');
    const items = [
      ...r.people.map((p) => ({ kind: 'person', p })),
      ...r.ending.map((b) => ({ kind: 'ban', b })),
    ];
    fillList($('ofList'), items, (x) => {
      const li = el('li');
      if (x.kind === 'person') {
        li.append(el('strong', `🔁 ${x.p.name}`), document.createTextNode(`: ${x.p.count} in 30 days (${x.p.actions.join(', ')})`));
      } else {
        li.append(el('strong', `⏳ ${x.b.name}`), document.createTextNode(`: ${x.b.kind} ban ends ${when(x.b.until)}`));
      }
      li.append(button('Open', 'link small', () => { showPage('players'); if (typeof lookup === 'function') lookup(x.kind === 'person' ? x.p.name : x.b.name); }));
      return li;
    }, 'Nothing needs a look. 🎉');
  }

  async function loadWordFilter() {
    const r = await api('/api/mod/wordfilter');
    $('wfWords').value = (r.words || []).join('\n');
    const sel = $('wfAlert');
    const chans = (window.discordInfo || (typeof discordInfo !== 'undefined' ? discordInfo : null) || {}).channels || [];
    sel.replaceChildren(el('option', 'No alert'), ...chans.map((c) => { const o = el('option', `Alert in #${c.name}`); o.value = c.id; return o; }));
    sel.options[0].value = '';
    sel.value = r.alertChannelId || '';
    $('wfTimeout').value = String(r.timeoutSeconds || 0);
  }

  function wireModeration() {
    $('ofLoad').addEventListener('click', (e) => busy(e.target, loadOffenders));
    $('tpAdd').addEventListener('click', (e) => busy(e.target, async () => {
      await post('/api/mod/templates', { name: $('tpName').value, reason: $('tpReason').value, message: $('tpMessage').value, hours: Number($('tpHours').value) });
      $('tpName').value = '';
      $('tpReason').value = '';
      $('tpMessage').value = '';
      loadTemplates();
    }));
    $('wfSave').addEventListener('click', (e) => busy(e.target, async () => {
      const r = await post('/api/mod/wordfilter', { words: $('wfWords').value, alertChannelId: $('wfAlert').value, timeoutSeconds: Number($('wfTimeout').value) });
      toast(r.message, true);
    }));
    $('maGo').addEventListener('click', (e) => {
      const n = $('maUsers').value.split(/[\s,;]+/).filter(Boolean).length;
      if (!n || !confirm(`${$('maAction').selectedOptions[0].textContent}: ${n} player${n === 1 ? '' : 's'}. Are you sure?`)) return;
      busy(e.target, async () => {
        const r = await post('/api/mod/mass', { action: $('maAction').value, users: $('maUsers').value, reason: $('maReason').value, hours: Number($('maHours').value), password: $('maPassword').value });
        $('maPassword').value = '';
        toast(r.message, true);
        fillList($('maResults'), r.results, (x) => el('li', `${x.ok ? '✅' : '❌'} ${x.user}: ${x.text}`), '');
      });
    });
  }

  async function loadMass() {
    const r = await api('/api/mod/mass');
    $('maAction').replaceChildren(...Object.entries(r.actions).map(([k, v]) => { const o = el('option', v); o.value = k; return o; }));
  }

  // ---------------------------------------------------------------- Bulk bans (Group & ranks page, v51)

  let bb = null; // what this account may do, from the server
  let bbStop = false;
  let bbRunning = false;
  const bbNames = () => {
    const seen = new Map();
    for (const n of $('bbUsers').value.split(/[\s,;]+/).map((x) => x.replace(/^@/, '')).filter(Boolean)) if (!seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n);
    return [...seen.values()];
  };

  function bbUi() {
    const d = bb && bb.what[$('bbWhat').value];
    if (!d) return;
    $('bbHoursBox').hidden = !d.ban;
    $('bbMessageBox').hidden = !d.ban;
    $('bbTellBox').hidden = !d.ban || !bb.tells;
    $('bbReasonLabel').textContent = !d.ban ? 'Reason (optional, goes in the log)' : d.group && bb.tells && bb.showsReason && $('bbTell').checked ? 'Reason (goes in the log and in their Discord message)' : 'Reason (goes in the log)';
    $('bbGo').textContent = d.ban ? 'Ban everyone listed' : 'Unban everyone listed';
    $('bbGo').className = d.ban ? 'danger' : 'primary';
  }

  async function loadBulkBans() {
    bb = await api('/api/mod/bulkban');
    const allowed = Object.keys(bb.what).length > 0;
    $('bbCard').dataset.perm = allowed ? 'owner bulk' : 'owner';
    $('bbCard').hidden = !allowed;
    if (!allowed) return;
    const was = $('bbWhat').value;
    $('bbWhat').replaceChildren(...Object.entries(bb.what).map(([k, d]) => { const o = el('option', d.label); o.value = k; return o; }));
    if (bb.what[was]) $('bbWhat').value = was;
    bbUi();
  }

  async function runBulkBans() {
    const names = bbNames();
    const what = $('bbWhat').value;
    const d = bb.what[what];
    if (!names.length) return toast('Type at least one username.', false);
    if (names.length > bb.max) return toast(`Up to ${bb.max} players at a time.`, false);
    const reason = $('bbReason').value.trim();
    if (d.ban && !reason) return toast('Fill in the reason. It goes in the log for each player.', false);
    const who = `${names.length} player${names.length === 1 ? '' : 's'}`;
    const length = d.ban ? ` (${$('bbHours').selectedOptions[0].textContent.toLowerCase()})` : '';
    if (!window.confirm(`${d.label}${length}: ${who}?\n\n${names.slice(0, 15).join('\n')}${names.length > 15 ? `\nand ${names.length - 15} more` : ''}`)) return undefined;
    const send = { what, hours: Number($('bbHours').value), reason, message: $('bbMessage').value, tell: $('bbTell').checked };
    const failed = [];
    let left = names;
    let ok = 0;
    bbRunning = true;
    bbStop = false;
    $('bbGo').disabled = true;
    $('bbStop').hidden = false;
    $('bbStop').disabled = false;
    $('bbProgress').hidden = false;
    $('bbBar').max = names.length;
    $('bbBar').value = 0;
    $('bbCount').textContent = `0 of ${names.length}…`;
    $('bbResults').replaceChildren();
    try {
      while (left.length && !bbStop) {
        const r = await post('/api/mod/bulkban', { ...send, users: left.join('\n') });
        if (r.waiting) {
          $('bbUsers').value = '';
          $('bbProgress').hidden = true;
          toast(r.message, true);
          return undefined;
        }
        for (const x of r.results) {
          if (x.ok) ok += 1;
          else failed.push(x.input);
          $('bbResults').append(el('li', `${x.ok ? '✅' : '❌'} ${x.text.startsWith(x.user) ? '' : `${x.user}: `}${x.text}`, x.ok ? '' : 'bad'));
        }
        left = r.left;
        $('bbBar').value = names.length - left.length;
        $('bbCount').textContent = `${names.length - left.length} of ${names.length}…`;
      }
    } catch (err) {
      fail(err);
      $('bbResults').append(el('li', `❌ Stopped: ${err.message} The last player or two may still have been done, so check the Bot log before trying again.`, 'bad'));
    } finally {
      bbRunning = false;
      $('bbGo').disabled = false;
      $('bbStop').hidden = true;
    }
    if ($('bbProgress').hidden) return undefined;
    // Anyone it didn't work for (or wasn't reached) stays in the box, ready to try again
    $('bbUsers').value = [...failed, ...left].join('\n');
    const others = failed.length + left.length;
    const note = others ? ` The other ${others === 1 ? 'one is' : `${others} are`} still in the box.` : '';
    $('bbCount').textContent = `${left.length ? 'Stopped' : 'Done'}: ${ok} of ${names.length} worked.${note}`;
    toast(`${d.label}: ${ok} of ${names.length} worked.`, ok === names.length);
    return undefined;
  }

  function wireBulkBans() {
    $('bbWhat').addEventListener('change', bbUi);
    $('bbTell').addEventListener('change', bbUi);
    $('bbGo').addEventListener('click', runBulkBans);
    $('bbStop').addEventListener('click', () => { bbStop = true; $('bbStop').disabled = true; });
    window.addEventListener('beforeunload', (e) => { if (bbRunning) e.preventDefault(); });
  }

  // ---------------------------------------------------------------- Evidence (player page)

  let evUser = null;
  async function player(user) {
    evUser = { id: Number(user.id), name: user.name };
    if (!templates.length && (can('gameban') || can('groupban') || can('strikes'))) await loadTemplates().catch(() => {});
    else drawTemplateChips();
    const box = $('pEvidence');
    if (!(can('lists') || can('strikes') || can('gameban'))) { box.hidden = true; return; }
    box.hidden = false;
    const r = await api(`/api/mod/evidence?user=${encodeURIComponent(user.id)}`);
    const grid = $('evList');
    grid.replaceChildren();
    if (!r.evidence.length) grid.append(el('p', 'No pictures yet.', 'muted small'));
    for (const e of r.evidence) {
      const fig = el('figure', '', 'evidence');
      const a = el('a');
      a.href = `/api/evidence/${encodeURIComponent(e.file)}`;
      a.target = '_blank';
      a.rel = 'noopener';
      const img = el('img');
      img.src = a.href;
      img.alt = e.note || 'Evidence';
      img.loading = 'lazy';
      a.append(img);
      fig.append(a, el('figcaption', `${e.note ? `${e.note} · ` : ''}${day(e.at)} by ${e.by}`, 'small'));
      if (can('strikes') || can('gameban') || can('groupban')) fig.append(button('Remove', 'link small', () => { if (confirm('Remove this picture?')) post('/api/mod/evidence', { user: evUser.id, id: e.id }).then(() => player(evUser)).catch(fail); }));
      grid.append(fig);
    }
  }

  function wireEvidence() {
    $('evAdd').addEventListener('click', (e) => {
      const f = $('evFile').files[0];
      if (!evUser) return toast('Look up a player first.', false);
      if (!f) return toast('Pick a picture first.', false);
      busy(e.target, async () => {
        const res = await fetch('/api/evidence', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Dashboard': '1', 'X-User-Id': String(evUser.id), 'X-User-Name': encodeURIComponent(evUser.name), 'X-Note': encodeURIComponent($('evNote').value) }, body: f });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
        toast(data.message, true);
        $('evFile').value = '';
        $('evNote').value = '';
        player(evUser);
      });
    });
  }

  // ---------------------------------------------------------------- Embed builder

  function embedBody() {
    const fields = $('ebFields').value.split('\n').map((l) => l.split('|')).filter((p) => p.length >= 2 && p[0].trim() && p.slice(1).join('|').trim()).map((p) => ({ name: p[0].trim(), value: p.slice(1).join('|').trim(), inline: false }));
    return { channelId: $('ebChannel').value, content: $('ebContent').value, title: $('ebTitle').value, description: $('ebText').value, color: $('ebColor').value, image: $('ebImage').value, thumbnail: $('ebThumb').value, footer: $('ebFooter').value, fields, timestamp: $('ebTime').checked, ping: $('ebPing').checked };
  }
  function drawPreview() {
    const b = embedBody();
    const box = $('ebPreview');
    box.replaceChildren();
    box.style.setProperty('--embed', b.color);
    if (b.content) box.append(el('p', b.content, 'eb-content'));
    const card = el('div', '', 'eb-card');
    if (/^https:\/\//.test(b.thumbnail)) { const t = el('img', '', 'eb-thumb'); t.src = b.thumbnail; t.alt = ''; card.append(t); }
    if (b.title) card.append(el('div', b.title, 'eb-title'));
    if (b.description) card.append(el('div', b.description, 'eb-text'));
    for (const f of b.fields) { const d = el('div', '', 'eb-field'); d.append(el('strong', f.name), el('div', f.value)); card.append(d); }
    if (/^https:\/\//.test(b.image)) { const i = el('img', '', 'eb-image'); i.src = b.image; i.alt = ''; card.append(i); }
    if (b.footer || b.timestamp) card.append(el('div', [b.footer, b.timestamp ? 'Today' : ''].filter(Boolean).join(' • '), 'eb-footer small'));
    box.append(card);
  }
  function fillEmbedChannels() {
    const info = typeof discordInfo !== 'undefined' ? discordInfo : null;
    if (!info || !info.channels) return;
    const keep = $('ebChannel').value;
    $('ebChannel').replaceChildren(...info.channels.map((c) => { const o = el('option', `#${c.name}`); o.value = c.id; return o; }));
    if (keep) $('ebChannel').value = keep;
  }
  function wireEmbed() {
    for (const id of ['ebContent', 'ebTitle', 'ebText', 'ebColor', 'ebImage', 'ebThumb', 'ebFooter', 'ebFields', 'ebTime']) $(id).addEventListener('input', drawPreview);
    $('ebPost').addEventListener('click', (e) => {
      if (!confirm(`Post this in ${$('ebChannel').selectedOptions[0] ? $('ebChannel').selectedOptions[0].textContent : 'the channel'}?`)) return;
      busy(e.target, async () => { const r = await post('/api/embed', embedBody()); toast(r.message, true); });
    });
    drawPreview();
  }

  // ---------------------------------------------------------------- Phone logins

  let phoneTimer = null;
  function wirePhoneLogin() {
    $('phoneLogin').addEventListener('click', async () => {
      clearInterval(phoneTimer);
      try {
        const r = await fetch('/api/qrlogin/start', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Dashboard': '1' }, body: '{}' });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Try again.');
        $('phoneLoginBox').hidden = false;
        $('phoneCode').textContent = d.code;
        const link = `${location.origin}/#approve=${d.id}`;
        $('phoneQr').src = `/api/qrlogin/qr?text=${encodeURIComponent(link)}`;
        $('phoneLoginNote').textContent = 'Waiting for your phone… (the code works for 3 minutes)';
        phoneTimer = setInterval(async () => {
          const p = await fetch('/api/qrlogin/poll', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Dashboard': '1' }, body: JSON.stringify({ id: d.id, secret: d.secret }) }).catch(() => null);
          if (!p) return;
          const x = await p.json().catch(() => ({}));
          if (p.status === 410) { clearInterval(phoneTimer); $('phoneLoginNote').textContent = x.error; return; }
          if (p.ok && x.ok) { clearInterval(phoneTimer); location.reload(); }
        }, 2500);
      } catch (err) {
        $('loginError').textContent = err.message;
      }
    });
    $('otherDeviceForm').addEventListener('submit', (e) => {
      e.preventDefault();
      approveByCode($('otherDeviceCode').value.trim());
    });
  }

  async function approveByCode(code, id = null) {
    try {
      const r = await post('/api/qrlogin/approve', { code, id });
      $('otherDeviceNote').textContent = r.message;
      $('otherDeviceCode').value = '';
      toast(r.message, true);
    } catch (err) {
      $('otherDeviceNote').textContent = err.message;
      toast(err.message, false);
    }
  }

  /** Opened from the QR code: #approve=<id> */
  async function checkApproveLink() {
    const m = /#approve=([\w-]+)/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname);
    try {
      const info = await post('/api/qrlogin/approve', { id: m[1], look: true });
      const typed = prompt(`Log in on "${info.device}"?\n\nOnly do this if it's your own device. Type the numbers shown on its screen:`);
      if (typed) approveByCode(typed.trim(), m[1]);
    } catch (err) {
      toast(err.message, false);
    }
  }

  // ---------------------------------------------------------------- page visits

  // ---------------------------------------------------------------- v47: publish a place file

  let plGames = [];
  let plLastGame = null;
  async function loadPlace() {
    const r = await api('/api/placepublish');
    plGames = r.games || [];
    $('plNoKey').hidden = r.apiKey;
    const keep = $('plGame').value;
    $('plGame').replaceChildren(...plGames.map((g) => Object.assign(el('option', `${g.name} (${g.universeId})`), { value: g.universeId })));
    if (keep && plGames.some((g) => g.universeId === keep)) $('plGame').value = keep;
    if (!plGames.length) {
      $('plGame').replaceChildren(Object.assign(el('option', 'No games in settings.txt'), { value: '' }));
      $('plGo').disabled = true;
    }
    fillPlace();
  }
  function fillPlace() {
    const g = plGames.find((x) => x.universeId === $('plGame').value);
    if (g && g.rootPlaceId) $('plPlace').value = g.rootPlaceId;
  }
  function wirePlace() {
    $('plGame').addEventListener('change', fillPlace);
    $('plPublish').addEventListener('change', () => { $('plGo').textContent = $('plPublish').checked ? 'Publish' : 'Save version'; });
    $('plGo').addEventListener('click', (e) => busy(e.target, async () => {
      const file = $('plFile').files && $('plFile').files[0];
      const g = plGames.find((x) => x.universeId === $('plGame').value);
      if (!g) throw new Error('Pick a game.');
      if (!file) throw new Error('Pick the .rbxl file you saved from Studio.');
      if (!/\.rbxlx?$/i.test(file.name)) throw new Error('Pick a .rbxl (or .rbxlx) place file, saved in Studio with File > Save to File.');
      const place = $('plPlace').value.trim();
      if (!/^\d{3,20}$/.test(place)) throw new Error("Type the Place ID (the number in the game's web address).");
      const publish = $('plPublish').checked;
      if (!confirm(`${publish ? 'Publish' : 'Save'} ${file.name} (${(file.size / 1048576).toFixed(1)} MB) to ${g.name}, place ${place}?${publish ? ' Players get it in new servers straight away.' : ''}`)) return;
      const pw = prompt('Type your password:');
      if (!pw) return;
      $('plInfo').textContent = `Uploading ${file.name}… this can take a minute for big games.`;
      $('plAfter').hidden = true;
      const res = await fetch('/api/placepublish', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Dashboard': '1', 'X-Universe': g.universeId, 'X-Place': place, 'X-Publish': publish ? '1' : '0', 'X-File-Name': encodeURIComponent(file.name), 'X-Confirm-Password': encodeURIComponent(pw) }, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { $('plInfo').textContent = data.error || `Error ${res.status}`; throw new Error(data.error || `Error ${res.status}`); }
      $('plInfo').textContent = data.message;
      toast(data.message, true);
      plLastGame = g;
      $('plAfter').hidden = !(publish && g.restart);
      $('plFile').value = '';
    }));
    $('plRestart').addEventListener('click', (e) => busy(e.target, async () => {
      const g = plLastGame;
      if (!g || !g.restart) return;
      if (!confirm(`Restart every server in ${g.name}? Players see "We've just released an update!" with a 10-second countdown, then rejoin into the new version.`)) return;
      const r = await api('/api/action', { action: 'gameshutdown', universeId: g.restart === 'main' ? '' : g.restart, preset: 'update', seconds: 10 });
      toast(r.message || 'Restart sent.', true);
      $('plAfter').hidden = true;
    }));
  }

  async function visit(page) {
    document.body.classList.toggle('view-only', Boolean(me && me.viewOnly));
    if (page === 'system' && me && me.owner) {
      if (!loaded.has('system')) { loaded.add('system'); wireSystem(); wirePlace(); }
      await Promise.all([loadChecks(), loadVersions(), loadStorage(), loadSettings(), loadLog(), loadPlace().catch((err) => { $('plInfo').textContent = err.message; })]);
    }
    if (page === 'gametools') {
      if (!loaded.has('gametools')) { loaded.add('gametools'); wireGameTools(); }
      await loadGameTools();
    }
    if (page === 'cafe') {
      if (!loaded.has('cafe')) { loaded.add('cafe'); wireCafe(); await loadGoalMetrics(); }
      await loadCafe();
    }
    if (page === 'handbook') {
      if (!loaded.has('handbook')) { loaded.add('handbook'); wireHandbook(); }
      const r = await api('/api/hr/handbook');
      hbPages = r.pages;
      drawHandbook();
      await loadFeedback();
    }
    if (page === 'group' && (can('owner') || can('bulk'))) {
      if (!loaded.has('group')) { loaded.add('group'); wireBulkBans(); }
      if (!bbRunning) await loadBulkBans();
    }
    if (page === 'moderation') {
      if (!loaded.has('moderation')) { loaded.add('moderation'); wireModeration(); }
      await loadTemplates();
      if (can('accounts') || can('discordtools')) await loadWordFilter().catch(() => {});
      if (me && me.owner) await loadMass().catch(() => {});
    }
    if (page === 'discord' && can('announce')) {
      if (!loaded.has('discord')) { loaded.add('discord'); wireEmbed(); }
      fillEmbedChannels();
    }
  }

  function start() {
    wirePhoneLogin();
    wireEvidence();
    setTimeout(() => { if (me) checkApproveLink(); else setTimeout(checkApproveLink, 2500); }, 1500);
    // the Discord channel list arrives after the page loads
    const again = setInterval(() => { if (typeof discordInfo !== 'undefined' && discordInfo) { fillEmbedChannels(); clearInterval(again); } }, 2000);
    setTimeout(() => clearInterval(again), 60_000);
    if (me && me.viewOnly) document.body.classList.add('view-only');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.BIG = { visit, player };
})();
