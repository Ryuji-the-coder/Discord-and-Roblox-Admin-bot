'use strict';
/* Staff dashboard, newer features: two-step login, devices, phone notifications,
   staff profiles, promotion requests, staff training, inactivity review,
   scheduled announcements, stats and undo. Uses helpers from app.js
   ($, el, api, toast, can, when, showPage, me). */

(() => {
  const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  // A list row: the words together on the left (buttons added later go on the right).
  const li = (...parts) => {
    const item = el('li');
    const text = el('span', '', 'list-text');
    for (const p of parts) text.append(typeof p === 'string' ? document.createTextNode(p) : p);
    item.append(text);
    return item;
  };
  const button = (text, onClick, cls = '') => {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await onClick(b);
      } catch (err) {
        toast(err.message, false);
      } finally {
        b.disabled = false;
      }
    });
    return b;
  };
  const fill = (list, items, render, empty) => {
    list.replaceChildren(...(items.length ? items.map(render) : [el('li', empty, 'empty')]));
  };
  const post = async (path, body, reload) => {
    const r = await api(path, body);
    if (r.message) toast(r.message, true);
    if (reload) await reload();
    return r;
  };

  // ---------------------------------------------------------- ⋯ menu next to player names

  let menu = null; // the open menu: { box, button }

  function closeMenu(focusButton = false) {
    if (!menu) return;
    const { box, button: b } = menu;
    box.remove();
    b.setAttribute('aria-expanded', 'false');
    menu = null;
    if (focusButton) b.focus();
  }

  /** Asks for a reason (or cancels). */
  const ask = (text, fallback = '') => {
    const r = prompt(text, fallback);
    return r === null ? null : r.trim();
  };

  /** The options for a player, depending on what this account may do. */
  function menuItems(name, idOrName, { inGame = false } = {}) {
    const id = /^\d+$/.test(String(idOrName ?? '')) ? String(idOrName) : null;
    const who = id || name;
    const items = [];
    items.push(['Open player', () => openPlayer(String(who))]);
    if (can('lists') || can('ranks')) items.push(['Staff profile', () => { showPage('profile'); $('profileQ').value = name; return loadProfile(name); }]);
    if (can('ranks')) {
      items.push(['Promote', () => doAction('promote', { user: String(who), reason: '' }, `Promote @${name} one rank?`)]);
      items.push(['Demote', () => doAction('demote', { user: String(who), reason: '' }, `Demote @${name} one rank?`)]);
    }
    items.push(['Suggest a promotion', () => {
      showPage('promotions');
      $('promoUser').value = name;
      $('promoReason').focus();
    }]);
    if (can('strikes')) {
      items.push(['Give a strike', () => {
        const reason = ask(`Reason for the strike on @${name}:`);
        if (!reason) return null;
        return doAction('strike', { user: String(who), reason }, null);
      }]);
      items.push(['Add to watchlist', () => {
        const reason = ask(`Why are you watching @${name}?`);
        if (!reason) return null;
        return doAction('watch', { user: String(who), reason }, null);
      }]);
    }
    if (can('gamekick') && inGame) {
      items.push(['Kick from the game', () => {
        const reason = ask(`Reason for kicking @${name} (they see it):`, 'Kicked by a moderator');
        if (reason === null) return null;
        return doAction('gamekick', { user: String(who), reason }, `Kick @${name} from the game?`);
      }]);
    }
    items.push(['Copy username', async () => {
      try {
        await navigator.clipboard.writeText(name);
        toast(`Copied ${name}.`, true);
      } catch {
        toast(name, true);
      }
    }]);
    if (id) items.push(['Roblox profile ↗', () => window.open(`https://www.roblox.com/users/${id}/profile`, '_blank', 'noopener')]);
    return items;
  }

  function openMenu(b, name, idOrName, opts) {
    closeMenu();
    const box = el('div', '', 'player-menu');
    box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', `Options for @${name}`);
    box.append(el('p', `@${name}`, 'player-menu-title'));
    const buttons = menuItems(name, idOrName, opts).map(([label, fn]) => {
      const item = el('button', label);
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.addEventListener('click', async () => {
        closeMenu();
        try {
          await fn();
        } catch (err) {
          toast(err.message, false);
        }
      });
      return item;
    });
    box.append(...buttons);
    document.body.append(box);
    // place it under the button, kept on screen
    const r = b.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w));
    let top = r.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
    box.style.left = `${left + window.scrollX}px`;
    box.style.top = `${top + window.scrollY}px`;
    b.setAttribute('aria-expanded', 'true');
    menu = { box, button: b };
    buttons[0].focus();
    box.addEventListener('keydown', (e) => {
      const i = buttons.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length].focus(); }
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(true); }
    });
  }

  function menuButton(name, idOrName, opts = {}) {
    const b = el('button', '', 'more-btn'); // the dots are drawn by CSS, so they aren't part of the row's text
    b.type = 'button';
    b.title = `Options for @${name}`;
    b.setAttribute('aria-label', `Options for @${name}`);
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menu && menu.button === b) closeMenu();
      else openMenu(b, name, idOrName, opts);
    });
    return b;
  }

  document.addEventListener('click', (e) => {
    if (menu && !menu.box.contains(e.target)) closeMenu();
  });
  window.addEventListener('resize', () => closeMenu());

  // ---------------------------------------------------------- undo (after an action)

  function offerUndo(undo) {
    const t = $('toast');
    const b = el('button', 'Undo', 'toast-undo');
    b.type = 'button';
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api('/api/undo', { id: undo.id });
        toast(r.message, true);
        if (typeof loadOverview === 'function') loadOverview().catch(() => {});
        if (typeof currentUser !== 'undefined' && currentUser && typeof lookup === 'function' && !$('player').hidden) lookup(currentUser).catch(() => {});
      } catch (err) {
        toast(err.message, false);
      }
    });
    t.append(' ', b);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 15000);
  }

  // ---------------------------------------------------------- two-step login

  async function loadTwoStep() {
    const r = await api('/api/2fa');
    $('twoStepLine').textContent = r.on
      ? `✅ On. You'll be asked for a code from your authenticator app when you log in. Backup codes left: ${r.backupLeft}.`
      : 'Off. Turn it on so a stolen password isn\'t enough to get into your account.';
    $('twoStepOn').hidden = r.on || !$('twoStepSetup').hidden;
    $('twoStepOff').hidden = !r.on;
    $('twoStepNew').hidden = !r.on;
  }

  function wireTwoStep() {
    $('twoStepOn').addEventListener('click', async () => {
      try {
        const r = await api('/api/2fa', { op: 'begin' });
        $('twoStepQr').src = r.qr;
        $('twoStepKey').textContent = r.secret;
        $('twoStepLink').href = r.url;
        $('twoStepSetup').hidden = false;
        $('twoStepOn').hidden = true;
        $('twoStepCode').focus();
      } catch (err) {
        toast(err.message, false);
      }
    });
    const showCodes = (codes) => {
      $('twoStepCodeList').textContent = codes.join('\n');
      $('twoStepCodes').hidden = false;
    };
    $('twoStepConfirm').addEventListener('click', async () => {
      try {
        const r = await api('/api/2fa', { op: 'confirm', code: $('twoStepCode').value.trim() });
        toast(r.message, true);
        $('twoStepSetup').hidden = true;
        $('twoStepCode').value = '';
        showCodes(r.codes);
        await loadTwoStep();
      } catch (err) {
        toast(err.message, false);
      }
    });
    $('twoStepCopy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('twoStepCodeList').textContent);
        toast('Copied.', true);
      } catch {
        toast('Press and hold the codes to copy them.', false);
      }
    });
    $('twoStepDone').addEventListener('click', () => {
      $('twoStepCodes').hidden = true;
      $('twoStepCodeList').textContent = '';
    });
    $('twoStepNew').addEventListener('click', async () => {
      const code = prompt('Type the 6-digit code from your authenticator app:');
      if (!code) return;
      try {
        const r = await api('/api/2fa', { op: 'newcodes', code });
        showCodes(r.codes);
        toast('New backup codes made. The old ones no longer work.', true);
        await loadTwoStep();
      } catch (err) {
        toast(err.message, false);
      }
    });
    $('twoStepOff').addEventListener('click', async () => {
      const password = prompt('Type your password to turn two-step login off:');
      if (!password) return;
      const code = prompt('And the 6-digit code from your authenticator app (or a backup code):');
      if (!code) return;
      try {
        await post('/api/2fa', { op: 'off', password, code }, loadTwoStep);
      } catch (err) {
        toast(err.message, false);
      }
    });
  }

  // ---------------------------------------------------------- devices

  async function loadDevices() {
    const r = await api('/api/devices');
    fill($('deviceList'), r.devices, (d) => {
      const item = li(el('strong', d.device), ` · signed in ${d.created ? when(d.created) : 'unknown'} · last used ${d.lastSeen ? when(d.lastSeen) : 'unknown'}${d.current ? ' · this device' : ''}`);
      if (!d.current) item.append(' ', button('Sign out', () => post('/api/devices', { op: 'signout', id: d.id }, loadDevices), 'warn'));
      return item;
    }, 'No devices.');
  }

  // ---------------------------------------------------------- phone app and notifications

  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
  let swReg = null;

  async function registration() {
    if (swReg) return swReg;
    if (!('serviceWorker' in navigator)) return null;
    swReg = await navigator.serviceWorker.register('/sw.js').catch(() => null);
    return swReg;
  }

  function b64ToBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }

  async function loadPush() {
    const how = $('pushHow');
    if (!window.isSecureContext) {
      how.textContent = 'Open the dashboard with its https:// address (your Tailscale link) to add it to your phone and get notifications.';
      $('pushOn').hidden = true;
      $('pushTopics').replaceChildren();
      return;
    }
    if (isIOS() && !isStandalone()) {
      how.textContent = 'To install it on your iPhone: tap the Share button in Safari, then "Add to Home Screen", then open the dashboard from the new icon. Turn notifications on from there.';
      $('pushOn').hidden = true;
      $('pushTopics').replaceChildren();
      return;
    }
    if (!pushSupported()) {
      how.textContent = "This browser can't show notifications. On a computer, use Chrome, Edge or Firefox; on iPhone, add it to your Home Screen first.";
      $('pushOn').hidden = true;
      return;
    }
    const reg = await registration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    const info = await api('/api/push');
    const mine = sub ? info.devices.find((d) => d.endpoint === sub.endpoint) : null;
    $('quietFrom').value = info.quiet ? info.quiet.from : '';
    $('quietTo').value = info.quiet ? info.quiet.to : '';
    how.textContent = mine
      ? '✅ Notifications are on for this device. Pick what you want to hear about:'
      : `${isStandalone() ? '' : 'Tip: add the dashboard to your Home Screen (Share > Add to Home Screen on iPhone) so it opens like an app. '}Turn notifications on to hear about new tickets, leave and more.`;
    $('pushOn').hidden = Boolean(mine);
    $('pushOff').hidden = !mine;
    $('pushTest').hidden = !mine;
    const chosen = new Set(mine ? mine.topics : info.topics.map((t) => t.key));
    $('pushTopics').replaceChildren(...info.topics.map((t) => {
      const row = el('label', '', 'switch-row');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = t.key;
      box.checked = chosen.has(t.key);
      box.addEventListener('change', async () => {
        if (!mine) return;
        const topics = [...$('pushTopics').querySelectorAll('input:checked')].map((x) => x.value);
        try {
          await api('/api/push', { op: 'topics', endpoint: mine.endpoint, topics });
        } catch (err) {
          toast(err.message, false);
        }
      });
      row.append(box, el('span', t.label));
      return row;
    }));
  }

  function wirePush() {
    $('pushOn').addEventListener('click', async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them in your phone or browser settings, then try again.');
        const reg = await registration();
        if (!reg) throw new Error("Couldn't set up notifications in this browser.");
        await navigator.serviceWorker.ready;
        const info = await api('/api/push');
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(info.publicKey) });
        const topics = [...$('pushTopics').querySelectorAll('input:checked')].map((x) => x.value);
        const device = navigator.userAgent.includes('iPhone') ? 'iPhone' : navigator.userAgent.includes('Android') ? 'Android phone' : 'Computer';
        await post('/api/push', { op: 'subscribe', subscription: sub.toJSON(), topics, device }, loadPush);
      } catch (err) {
        toast(err.message, false);
      }
    });
    $('pushOff').addEventListener('click', async () => {
      try {
        const reg = await registration();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (sub) {
          await api('/api/push', { op: 'unsubscribe', endpoint: sub.endpoint });
          await sub.unsubscribe().catch(() => {});
        }
        toast('Notifications are off for this device.', true);
        await loadPush();
      } catch (err) {
        toast(err.message, false);
      }
    });
    $('quietSave').addEventListener('click', async () => {
      try {
        await post('/api/push', { op: 'quiet', from: $('quietFrom').value, to: $('quietTo').value });
      } catch (err) {
        toast(err.message, false);
      }
    });
    $('pushTest').addEventListener('click', async () => {
      try {
        await post('/api/push', { op: 'test' });
      } catch (err) {
        toast(err.message, false);
      }
    });
  }

  // ---------------------------------------------------------- staff profile

  let profileName = '';
  async function loadProfile(q) {
    const p = await api(`/api/staffprofile?q=${encodeURIComponent(q)}`);
    profileName = p.user.name;
    $('profileBox').hidden = false;
    $('profileName').textContent = p.user.displayName && p.user.displayName !== p.user.name ? `${p.user.displayName} (@${p.user.name})` : `@${p.user.name}`;
    $('profileRank').textContent = p.rank ? `${p.rank.name} (rank ${p.rank.rank})` : 'Not in the group';
    $('profilePic').hidden = !p.user.headshot;
    if (p.user.headshot) $('profilePic').src = p.user.headshot;
    const badges = [];
    if (p.quota) badges.push(p.quota.status === 'met' ? `✅ Quota met this week (${p.quota.sessions}/${p.quota.needed})` : p.quota.status === 'leave' ? '🌴 On leave' : p.quota.status === 'short' ? `⚠️ Below quota this week (${p.quota.sessions}/${p.quota.needed})` : `${p.quota.sessions} sessions this week`);
    badges.push(p.discordLinked ? 'Discord linked' : 'Discord not linked');
    if (p.strikes.length) badges.push(`${p.strikes.length} strike${p.strikes.length === 1 ? '' : 's'}`);
    $('profileBadges').textContent = badges.join(' · ');
    const facts = [
      ['Hosted', `${p.sessions.hosted}${p.sessions.lastHosted ? ` (last ${day(p.sessions.lastHosted)})` : ''}`],
      ['Attended', `${p.sessions.attended}${p.sessions.lastAttended ? ` (last ${day(p.sessions.lastAttended)})` : ''}`],
      ['Time in game on shifts', `${Math.floor(p.sessions.minutes / 60)}h ${p.sessions.minutes % 60}m`],
      ['Actions they have taken', String(p.actionsGiven)],
    ];
    $('profileSessions').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
    fill($('profileRanks'), p.rankHistory, (e) => li(`${day(e.at)}: ${e.action}${e.details ? ` · ${e.details}` : ''}${e.by ? ` (by ${e.by})` : ''}`), 'No rank changes recorded.');
    fill($('profileTraining'), p.training, (t) => li(el('strong', t.training), ` · ${day(t.at)} · by ${t.by}${t.note ? ` · ${t.note}` : ''}`), 'No training recorded.');
    fill($('profileStrikes'), p.strikes, (s) => li(`${day(s.at)}: ${s.reason}${s.by ? ` (by ${s.by})` : ''}`), 'No strikes.');
    fill($('profileLeave'), p.leave, (l) => li(`${day(l.start)} to ${day(l.end)} · ${l.status}${l.reason ? ` · ${l.reason}` : ''}`), 'No leave.');
    fill($('profileNotes'), p.notes, (n) => li(`${day(n.at)}: ${n.text}${n.by ? ` (${n.by})` : ''}`), 'No notes.');
    fill($('profilePromos'), p.promotions, (x) => li(`${day(x.created)}: ${x.fromRankName} → ${x.toRankName} · ${x.status} · suggested by ${x.by}`), 'None.');
    const x = p.extra;
    $('profileExtraCard').hidden = !x;
    if (x) {
      const facts = [
        ['Kudos received', String(x.kudosCount)],
        ['Day streak', String(x.streak)],
        ['Mentor', x.mentor || '—'],
        ['Mentoring', x.mentees.length ? x.mentees.join(', ') : '—'],
        ['Languages', x.languages.length ? x.languages.join(', ') : '—'],
        ['Time zone', x.timezone || '—'],
        ['Usually free', x.availability || '—'],
        ['Missed shifts', String(x.noShows)],
        ['Knowledge checks', x.quiz ? `${x.quiz.right} of ${x.quiz.total} right` : '—'],
      ];
      $('profileExtra').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
      fill($('profileKudos'), x.kudos, (k) => li(`💙 ${day(k.at)} from ${k.from}: “${k.reason}”`), 'No kudos yet.');
    }
  }

  function wireProfile() {
    $('profileForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('profileQ').value.trim();
      if (q) loadProfile(q).catch((err) => toast(err.message, false));
    });
    $('profileOpenPlayer').addEventListener('click', () => {
      showPage('players');
      $('lookupInput').value = profileName;
      if (typeof lookup === 'function') lookup(profileName).catch((err) => toast(err.message, false));
    });
    $('profileSuggest').addEventListener('click', () => {
      showPage('promotions');
      $('promoUser').value = profileName;
      $('promoReason').focus();
    });
  }

  // ---------------------------------------------------------- ban appeals

  async function loadAppeals() {
    const r = await api('/api/appeals');
    $('appealsOff').hidden = r.on;
    const who = (x) => (x.robloxName ? playerLink(x.robloxName, x.robloxId) : el('strong', x.discordName));
    fill($('appealsOpen'), r.open, (x) => {
      const item = li(el('strong', `#${x.id} ${x.label}: `), who(x), el('span', ` · Discord: ${x.discordName} · ${when(x.at)}`, 'muted small'));
      item.classList.add('appeal');
      item.dataset.commentId = String(x.id);
      for (const [label, text] of [['Banned for', x.reason], ['Why unban', x.why], ['Anything else', x.extra]]) {
        if (!text) continue;
        const p = el('p', '', 'small appeal-text');
        p.append(el('strong', `${label}: `), document.createTextNode(text));
        item.append(p);
      }
      const actions = el('div', '', 'buttons');
      if (x.canDecide) {
        const decide = async (accept) => {
          const title = `${accept ? 'Accept' : 'Deny'} appeal #${x.id}. Message to them (optional, sent in their DM):`;
          const note = window.PERSONAL ? await window.PERSONAL.ask(title, 'appeal') : prompt(title, '');
          if (note === null) return null;
          return post('/api/appeals', { op: 'decide', id: x.id, accept, note }, loadAppeals);
        };
        actions.append(button('Accept', () => decide(true), 'primary'), button('Deny', () => decide(false), 'warn'));
      } else {
        actions.append(el('span', `You need the "${x.label === 'Discord server ban' ? 'Discord channel tools' : x.label === 'Game ban' ? 'Ban and unban from the game' : 'Ban, temp ban and unban from the group'}" permission to decide this one.`, 'muted small'));
      }
      item.append(actions);
      return item;
    }, 'No appeals waiting.');
    fill($('appealsRecent'), r.recent, (x) => {
      const item = li(`${x.status === 'accepted' ? '✅' : '❌'} #${x.id} ${x.label}: `, who(x), ` · ${x.status} by ${x.decidedBy}, ${when(x.decidedAt)}${x.unbanned ? ' · unbanned' : ''}`);
      if (x.note) item.append(el('p', `Message: “${x.note}”`, 'small muted'));
      item.classList.add('appeal');
      item.dataset.commentId = String(x.id);
      return item;
    }, 'No decisions yet.');
    if (window.PERSONAL) {
      window.PERSONAL.attachComments($('appealsOpen'), 'appeal').catch(() => {});
      window.PERSONAL.attachComments($('appealsRecent'), 'appeal').catch(() => {});
    }
  }

  // ---------------------------------------------------------- promotion requests

  async function loadPromotions() {
    const r = await api('/api/promotions');
    const keep = $('promoTo').value;
    $('promoTo').replaceChildren(Object.assign(el('option', 'The next rank up'), { value: '' }), ...r.roles.map((x) => Object.assign(el('option', `${x.name} (rank ${x.rank})`), { value: String(x.id) })));
    $('promoTo').value = keep;
    fill($('promoPending'), r.pending, (x) => {
      const item = li(playerLink(x.name, x.robloxId), `: ${x.fromRankName} → ${x.toRankName}`, el('br'), el('span', `“${x.reason}” · suggested by ${x.by}, ${when(x.created)}`, 'muted small'));
      const actions = el('div', '', 'buttons');
      actions.append(button('Profile', () => { showPage('profile'); $('profileQ').value = x.name; return loadProfile(x.name); }));
      if (r.canDecide) {
        actions.append(
          button('Approve', () => (confirm(`Promote @${x.name} to ${x.toRankName}?`) ? post('/api/promotions', { op: 'decide', id: x.id, approve: true }, loadPromotions) : null), 'primary'),
          button('Deny', () => {
            const note = prompt('Why? (optional, saved with the request)');
            if (note === null) return null;
            return post('/api/promotions', { op: 'decide', id: x.id, approve: false, note }, loadPromotions);
          }, 'warn'),
        );
      }
      item.append(actions);
      return item;
    }, 'Nothing waiting.');
    fill($('promoRecent'), r.recent, (x) => li(`${x.status === 'approved' ? '✅' : '❌'} @${x.name}: ${x.fromRankName} → ${x.toRankName} · ${x.status} by ${x.decidedBy}${x.note ? ` (“${x.note}”)` : ''} · suggested by ${x.by}`), 'No decisions yet.');
  }

  function wirePromotions() {
    $('promoForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await post('/api/promotions', { op: 'suggest', user: $('promoUser').value.trim(), toRoleId: $('promoTo').value, reason: $('promoReason').value.trim() }, loadPromotions);
        $('promoUser').value = '';
        $('promoReason').value = '';
        $('promoTo').value = '';
      } catch (err) {
        toast(err.message, false);
      }
    });
  }

  // ---------------------------------------------------------- staff training

  let trainingData = null;
  function drawTraining() {
    const r = trainingData;
    const q = $('trainFilter').value.trim().toLowerCase();
    const people = r.people.filter((p) => !q || p.name.toLowerCase().includes(q) || p.trainings.some((t) => t.toLowerCase().includes(q)));
    fill($('trainList'), people, (p) => {
      const item = li(playerLink(p.name, p.robloxId), ': ');
      for (const t of p.trainings) {
        const chip = el('span', t, 'chip');
        if (r.canEdit) {
          const x = button('×', () => (confirm(`Remove ${t} from @${p.name}?`) ? post('/api/training', { op: 'remove', robloxId: String(p.robloxId), training: t }, loadTraining) : null), 'chip-x');
          x.setAttribute('aria-label', `Remove ${t}`);
          chip.append(x);
        }
        item.append(chip, ' ');
      }
      return item;
    }, q ? 'Nobody matches.' : 'No training recorded yet.');
  }

  async function loadTraining() {
    const r = await api('/api/training');
    trainingData = r;
    $('trainAddCard').hidden = !r.canEdit;
    $('trainSetupCard').hidden = !r.canSetup;
    const keep = $('trainType').value;
    $('trainType').replaceChildren(...r.types.map((t) => Object.assign(el('option', t), { value: t })));
    if (r.types.includes(keep)) $('trainType').value = keep;
    if (document.activeElement !== $('trainTypes')) $('trainTypes').value = r.types.join('\n');
    $('trainRequire').replaceChildren(Object.assign(el('option', 'None: anyone with a host role'), { value: '' }), ...r.types.map((t) => Object.assign(el('option', t), { value: t })));
    $('trainRequire').value = r.requireToHost;
    drawTraining();
  }

  function wireTraining() {
    $('trainForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await post('/api/training', { op: 'add', user: $('trainUser').value.trim(), training: $('trainType').value, note: $('trainNote').value.trim() }, loadTraining);
        $('trainUser').value = '';
        $('trainNote').value = '';
      } catch (err) {
        toast(err.message, false);
      }
    });
    $('trainFilter').addEventListener('input', () => trainingData && drawTraining());
    $('trainTypesSave').addEventListener('click', () => post('/api/training', { op: 'types', types: $('trainTypes').value.split('\n') }, loadTraining).catch((err) => toast(err.message, false)));
    $('trainRequireSave').addEventListener('click', () => post('/api/training', { op: 'require', training: $('trainRequire').value }, loadTraining).catch((err) => toast(err.message, false)));
  }

  // ---------------------------------------------------------- inactivity review

  // v50: staff scorecards
  async function loadScorecards() {
    if (!(can('accounts') || can('ranks'))) { $('scoreCard').hidden = true; return; }
    const r = await api('/api/scorecards');
    $('scoreCard').hidden = false;
    $('scoreQuietDays').textContent = String(r.quietDays);
    const tb = $('scoreTable').querySelector('tbody');
    tb.replaceChildren(...(r.rows.length ? r.rows.map((x) => {
      const tr = document.createElement('tr');
      const name = el('td', x.roblox && x.roblox.toLowerCase() !== x.name.toLowerCase() ? `${x.name} (@${x.roblox})` : x.name);
      const tag = el('td', x.onLeave ? '🏖️ On leave' : x.quiet ? '💤 Gone quiet' : '');
      if (x.quiet) tr.className = 'row-warn';
      tr.append(name, el('td', String(x.hosted)), el('td', String(x.modActions)), el('td', String(x.dashActions)), el('td', x.lastActive ? when(x.lastActive) : 'Not in the last 30 days'), tag);
      return tr;
    }) : [Object.assign(document.createElement('tr'), { innerHTML: '<td colspan="6" class="muted">No staff accounts yet.</td>' })]));
  }

  async function loadInactive() {
    if (!(can('ranks') || can('strikes'))) {
      $('inactiveCard').hidden = true;
      return;
    }
    const r = await api('/api/inactive');
    $('inactiveCard').hidden = !r.on;
    if (!r.on) return;
    fill($('inactiveList'), r.rows, (x) => {
      const item = li(playerLink(x.name, x.id), ` · ${x.roleName} · ${x.sessions}${r.quota ? `/${r.quota}` : ''} sessions this week · ${x.minutes} minutes in game`);
      const actions = el('div', '', 'buttons');
      actions.append(button('Profile', () => { showPage('profile'); $('profileQ').value = x.name; return loadProfile(x.name); }));
      if (r.canWarn) {
        actions.append(button('Warn (strike)', () => {
          const reason = prompt(`Reason for the strike on @${x.name}:`, 'Below the weekly activity quota');
          if (!reason) return null;
          return doAction('strike', { user: x.name, reason }, null, null, loadInactive);
        }, 'warn'));
      }
      if (r.canDemote) actions.append(button('Demote', () => doAction('demote', { user: x.name, reason: 'Below the weekly activity quota' }, `Demote @${x.name} one rank?`, null, loadInactive), 'danger'));
      item.append(actions);
      return item;
    }, r.quota ? 'Everyone has met the quota (or is on leave). 🎉' : 'Nobody with zero sessions this week.');
  }

  // ---------------------------------------------------------- scheduled announcements

  async function loadScheduled() {
    if (!can('announce')) {
      $('schedCard').hidden = true;
      return;
    }
    const r = await api('/api/scheduled');
    if (!$('schedDay').value) {
      const d = new Date(Date.now() + 3600_000);
      $('schedDay').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      $('schedTime').value = `${String(d.getHours()).padStart(2, '0')}:00`;
    }
    // Discord channels: from the Discord page's data, if loaded
    try {
      const d = await api('/api/discord');
      const keep = $('schedChannel').value;
      const chans = (d.channels || []).filter((c) => c.canPost !== false);
      $('schedChannel').replaceChildren(Object.assign(el('option', 'The announcement channel'), { value: '' }), ...chans.map((c) => Object.assign(el('option', `#${c.name}`), { value: c.id })));
      $('schedChannel').value = keep;
    } catch {
      // Discord info is optional here
    }
    const label = { waiting: '⏳ Waiting', posting: '…', posted: '✅ Posted', 'partly posted': '⚠️ Partly posted', failed: '❌ Failed', missed: '❌ Missed', cancelled: 'Cancelled' };
    fill($('schedList'), r.items, (x) => {
      const where = [x.discord ? 'Discord' : null, x.game ? 'in game' : null, x.shout ? 'group shout' : null].filter(Boolean).join(', ');
      const item = li(el('strong', `${label[x.status] || x.status} · ${when(x.at)}`), ` · ${where} · by ${x.by}`, el('br'), el('span', x.title ? `${x.title}: ${x.message}` : x.message, 'small'));
      if (x.results && x.results.length && x.status !== 'posted') item.append(el('br'), el('span', x.results.join(' · '), 'muted small'));
      if (x.status === 'waiting') item.append(' ', button('Cancel', () => (confirm('Cancel this announcement?') ? post('/api/scheduled', { op: 'cancel', id: x.id }, loadScheduled) : null), 'warn'));
      return item;
    }, 'Nothing scheduled.');
  }

  function wireScheduled() {
    const count = () => {
      const n = $('schedText').value.length;
      const limits = [];
      if ($('schedGame').checked && n > 200) limits.push('too long for in game (200)');
      if ($('schedShout').checked && n > 255) limits.push('too long for the shout (255)');
      $('schedCount').textContent = `${n} characters${limits.length ? ` · ${limits.join(', ')}` : ''}`;
    };
    for (const id of ['schedText', 'schedGame', 'schedShout']) $(id).addEventListener('input', count);
    $('schedForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const at = new Date(`${$('schedDay').value}T${$('schedTime').value}`).getTime();
      try {
        await post('/api/scheduled', { op: 'add', at, title: $('schedTitle').value.trim(), message: $('schedText').value.trim(), discord: $('schedDiscord').checked, channelId: $('schedChannel').value, game: $('schedGame').checked, shout: $('schedShout').checked }, loadScheduled);
        $('schedText').value = '';
        $('schedTitle').value = '';
        count();
      } catch (err) {
        toast(err.message, false);
      }
    });
  }

  // ---------------------------------------------------------- stats

  function bars(box, items, { value = 'count', every = 1, suffix = '' } = {}) {
    box.replaceChildren();
    if (!items.length || items.every((x) => !x[value])) {
      box.append(el('p', 'Not enough data yet. Check back after the bot has been running for a day or two.', 'muted small'));
      return;
    }
    const NS = 'http://www.w3.org/2000/svg';
    const W = Math.max(280, Math.round(box.clientWidth || 640));
    const H = W < 500 ? 170 : 180;
    const pad = { l: 32, r: 6, t: 14, b: 26 };
    const max = Math.max(1, ...items.map((x) => x[value]));
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'chart-svg');
    svg.setAttribute('role', 'img');
    const bw = (W - pad.l - pad.r) / items.length;
    const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
    const text = (x, yy, t, anchor = 'middle', cls = 'axis') => {
      const n = document.createElementNS(NS, 'text');
      n.setAttribute('x', x);
      n.setAttribute('y', yy);
      n.setAttribute('text-anchor', anchor);
      n.setAttribute('class', cls);
      n.textContent = t;
      svg.append(n);
    };
    text(pad.l - 4, pad.t + 4, String(max), 'end');
    text(pad.l - 4, H - pad.b, '0', 'end');
    const step = Math.max(every, Math.ceil(items.length / Math.floor((W - pad.l) / (W < 500 ? 48 : 38))));
    const readout = el('p', W < 500 ? 'Tap a bar to see its number.' : '', 'chart-readout small muted');
    items.forEach((x, i) => {
      const v = x[value];
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', pad.l + i * bw + bw * 0.15);
      r.setAttribute('y', y(v));
      r.setAttribute('width', Math.max(1, bw * 0.7));
      r.setAttribute('height', Math.max(0, H - pad.b - y(v)));
      r.setAttribute('rx', 2);
      r.setAttribute('class', 'bar');
      const tip = document.createElementNS(NS, 'title');
      tip.textContent = `${x.label}: ${v}${suffix}`;
      r.append(tip);
      r.addEventListener('click', () => {
        for (const o of svg.querySelectorAll('.bar.picked')) o.classList.remove('picked');
        r.classList.add('picked');
        readout.textContent = `${x.label}: ${v}${suffix}`;
      });
      svg.append(r);
      if (i % step === 0) text(pad.l + i * bw + bw / 2, H - 6, x.label);
    });
    box.append(svg, readout);
  }

  let statsData = null;
  function drawStats() {
    const r = statsData;
    bars($('statsHours'), r.byHour, { suffix: ' players on average' });
    bars($('statsDays'), r.days, { value: 'peak', suffix: ' players at the busiest moment' });
    bars($('statsVisits'), r.visitsByDay, { suffix: ' visits' });
    bars($('statsShifts'), r.weeks.map((w) => ({ label: w.label, count: w.shifts + w.training })), { suffix: ' sessions' });
    bars($('statsPromos'), r.weeks.map((w) => ({ label: w.label, count: w.promotions })), { suffix: ' promotions' });
    const orders = r.orders;
    $('ordersCard').hidden = !orders;
    if (orders) {
      bars($('ordersDays'), orders.days.map((d) => ({ label: d.day.slice(8, 10) + '/' + d.day.slice(5, 7), count: d.paid })), { suffix: ' orders', every: 1 });
      fill($('ordersTop'), orders.top, (t) => li(el('strong', t.name), ` · ${t.orders} order${t.orders === 1 ? '' : 's'}`), 'No orders yet this week.');
    }
    const sales = r.sales;
    $('salesCard').hidden = !sales;
    if (sales) {
      const n = (x) => Number(x).toLocaleString('en-GB');
      $('salesToday').textContent = n(sales.today.robux);
      $('salesWeek').textContent = n(sales.week.robux);
      $('salesMonth').textContent = n(sales.month.robux);
      bars($('salesDays'), sales.days.map((d) => ({ label: d.day.slice(8, 10) + '/' + d.day.slice(5, 7), count: d.robux })), { suffix: ' Robux', every: 1 });
      fill($('salesTop'), sales.top, (t) => li(el('strong', t.name), ` · ${n(t.count)} sold · ${n(t.robux)} R$`), 'No sales yet.');
      $('salesNote').textContent = `${sales.since ? `Counting since ${day(sales.since)}. ` : 'The first count happens within an hour. '}Amounts are what the group receives after Roblox's share. Sales still pending at Roblox are added once they clear.`;
    }
  }

  async function loadStats() {
    statsData = await api('/api/charts');
    $('statsNote').textContent = `${statsData.now ? `Playing now (at the last check, ${when(statsData.now.at)}): ${statsData.now.count}. ` : ''}The bot counts players every 10 minutes while it's running. Weeks start on Monday.`;
    $('statsBest').textContent = statsData.bestHour ? `Busiest time: around ${statsData.bestHour}. Good for shifts and training.` : '';
    drawStats();
  }

  let resize = null;
  window.addEventListener('resize', () => {
    clearTimeout(resize);
    resize = setTimeout(() => { if (statsData && !$('statsHours').closest('.page').hidden) drawStats(); }, 150);
  });

  // ---------------------------------------------------------- needs attention (Overview)

  function afterOverview(o) {
    const items = o.attention || [];
    $('attentionCard').hidden = !items.length;
    fill($('attentionList'), items, (x) => {
      const item = li(el('strong', String(x.count)), ` ${x.label}`);
      if (x.bad) item.classList.add('bad');
      item.append(button('Open', () => showPage(x.page)));
      return item;
    }, '');
  }

  // ---------------------------------------------------------- download as a spreadsheet

  async function download(type, b) {
    const headers = {};
    if (typeof pickedServer !== 'undefined' && pickedServer) headers['X-Server'] = pickedServer;
    const res = await fetch(`/api/export?type=${encodeURIComponent(type)}`, { credentials: 'same-origin', headers });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Error ${res.status}`);
    }
    const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || `${type}.csv`;
    const url = URL.createObjectURL(await res.blob());
    const a = el('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast(`Downloaded ${name}.`, true);
  }

  function wireExports() {
    $('exportGo').addEventListener('click', async () => {
      $('exportGo').disabled = true;
      try {
        await download($('exportType').value);
      } catch (err) {
        toast(err.message, false);
      } finally {
        $('exportGo').disabled = false;
      }
    });
    for (const b of document.querySelectorAll('.export-btn')) {
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await download(b.dataset.export);
        } catch (err) {
          toast(err.message, false);
        } finally {
          b.disabled = false;
        }
      });
    }
  }

  // ---------------------------------------------------------- staff hub (v25)

  let hubData = null;
  const STATUS_TEXT = { open: 'Open', planned: 'Planned', done: 'Done', declined: 'Declined' };
  async function loadHub() {
    const h = await api('/api/hub');
    hubData = h;
    const show = (key, yes) => { for (const c of document.querySelectorAll(`[data-hub="${key}"]`)) c.hidden = !yes; };
    const anyOn = Object.values(h.on).some(Boolean);
    $('hubNote').hidden = anyOn;
    for (const e of document.querySelectorAll('[data-page="hub"] .edit-only')) e.hidden = !h.canEdit;
    show('rota', h.on.directory && h.rota.length > 0);
    show('kudos', h.on.kudos);
    show('suggestions', h.on.suggestions);
    show('notices', h.on.community);
    show('polls', h.on.community);
    show('handover', h.on.shifttools);
    show('noshows', h.on.shifttools);
    show('ratings', h.on.modtools);
    show('exits', h.on.modtools);
    show('staff', h.on.staffcare || h.on.mentors || h.on.directory || h.on.modtools || h.on.shifttools);
    show('rules', h.on.knowledge);
    show('questions', h.on.knowledge);
    show('replies', h.on.modtools);
    show('digest', h.digestReady);

    fill($('hubRota'), h.rota, (r) => li(el('strong', `${r.type === 'training' ? 'Training' : 'Shift'} ${when(r.at)}`), ` · open: ${r.open.join(', ')}`, el('br'), el('span', r.free.length ? r.free.map((f) => `${f.name}${f.canHost ? '' : ' (no host training)'}${f.noShows ? ` (${f.noShows} missed)` : ''}`).join(', ') : 'Nobody has said they are usually free then.', 'small')), 'No open spots coming up.');
    fill($('hubKudosBoard'), h.kudos.board, (b) => li(`${b.name}: ${b.count}`), 'No kudos this week yet.');
    fill($('hubKudos'), h.kudos.recent, (k) => li(el('strong', k.to), ` from ${k.from}: “${k.reason}”`, el('span', ` ${day(k.at)}`, 'muted small')), 'None yet.');
    fill($('hubSuggestions'), h.suggestions, (x) => {
      const item = li(el('strong', `#${x.n} `), x.text, el('br'), el('span', `${x.by} · ${day(x.at)} · 👍 ${x.votes}${x.reply ? ` · reply: ${x.reply}` : ''}`, 'muted small'));
      if (h.canEdit) {
        const pick = document.createElement('select');
        pick.setAttribute('aria-label', 'Status');
        for (const [k, v] of Object.entries(STATUS_TEXT)) pick.append(Object.assign(el('option', v), { value: k }));
        pick.value = x.status;
        const actions = el('div', '', 'buttons');
        actions.append(pick, button('Save', async () => {
          const replyText = prompt('A reply people will see (optional):', x.reply || '');
          if (replyText === null) return;
          await post('/api/hub', { op: 'suggestion', id: x.id, status: pick.value, reply: replyText }, loadHub);
        }));
        item.append(actions);
      } else item.append(el('span', STATUS_TEXT[x.status] || x.status, 'pill'));
      return item;
    }, 'No suggestions yet. Staff send them with /suggest.');
    fill($('hubNotices'), h.notices, (n) => li(el('strong', n.title), ` · read by ${n.read}`, el('br'), el('span', n.unread.length ? `Not read yet: ${n.unread.slice(0, 40).join(', ')}${n.unread.length > 40 ? '…' : ''}` : 'Everyone on the staff list has read it. ✅', 'small')), 'No notices yet.');
    fill($('hubPolls'), h.polls, (p) => li(el('strong', p.question), ` · ${p.closed ? 'closed' : `closes ${when(p.closesAt)}`}`, el('br'), el('span', p.options.map((o, i) => `${o}: ${p.counts[i]}`).join(' · '), 'small')), 'No polls yet. Post one in Discord with /poll.');
    fill($('hubEvents'), h.events, (e) => li(el('strong', e.title), ` · ${when(e.at)} · ✅ ${e.going} · 🤔 ${e.maybe} · ❌ ${e.no}`), 'No events coming up. Post one in Discord with /event.');
    fill($('hubHandovers'), h.handovers, (x) => li(el('strong', x.from), `: ${x.note}`, el('span', ` ${when(x.at)}`, 'muted small')), 'No handover notes yet.');
    fill($('hubNoShows'), h.noShows, (x) => li(`❗ ${x.name} · ${x.role} · ${x.type} ${when(x.at)}`), 'No missed shifts.');
    fill($('hubGhosts'), h.ghosts, (g) => li(`👻 ${g.type} hosted by ${g.host || '?'} · ${when(g.at)} · ${g.why}`), 'No ghost shifts.');
    $('hubRatingsLine').textContent = h.ratings.count ? `${h.ratings.average} ★ average from ${h.ratings.count} rating${h.ratings.count === 1 ? '' : 's'}` : 'No ratings yet.';
    fill($('hubRatings'), h.ratings.byStaff, (r) => li(`${r.who}: ${r.average} ★ (${r.count})`), '');
    fill($('hubExits'), h.exits, (x) => li(el('strong', x.name), `: ${x.text}`, el('span', ` ${day(x.at)}`, 'muted small')), 'None yet.');

    $('hubStaffNote').textContent = h.rosterReady ? 'Everyone in the staff ranks (from Shift attendance). Staff fill in their own details with /staff languages, /staff timezone and /staff availability.' : 'The staff list fills in within an hour of switching on one of these add-ons, or press "Refresh the staff list now".';
    renderHubStaff();
    if (document.activeElement !== $('hubRules')) $('hubRules').value = h.rules;
    if (document.activeElement !== $('hubQuestions')) $('hubQuestions').value = h.questions;
    fill($('hubQuiz'), h.quizScores, (q) => li(`Discord user ${q.discordId}: ${q.right} of ${q.right + q.wrong} right`), '');
    renderReplies(h.replies);
  }

  function renderHubStaff() {
    const h = hubData;
    if (!h) return;
    const q = $('hubStaffFilter').value.trim().toLowerCase();
    const rows = h.staff.filter((p) => !q || [p.name, p.roleName, p.mentor, ...p.languages].join(' ').toLowerCase().includes(q));
    const body = $('hubStaff').querySelector('tbody');
    body.replaceChildren(...rows.map((p) => {
      const tr = document.createElement('tr');
      const td = (...parts) => { const c = document.createElement('td'); c.append(...parts); return c; };
      const nameCell = td(playerLink(p.name, p.robloxId));
      if (p.oncall) nameCell.append(el('span', ' on call', 'pill'));
      let mentorCell = td(p.mentor || '—');
      if (h.canEdit) {
        const pick = document.createElement('select');
        pick.setAttribute('aria-label', `Mentor for ${p.name}`);
        pick.append(Object.assign(el('option', '—'), { value: '' }), ...h.staff.filter((m) => m.robloxId !== p.robloxId).map((m) => Object.assign(el('option', m.name), { value: String(m.robloxId) })));
        pick.value = p.mentorId ? String(p.mentorId) : '';
        pick.addEventListener('change', () => post('/api/hub', { op: 'mentor', robloxId: p.robloxId, mentorId: pick.value, tell: true }, loadHub).catch((err) => toast(err.message, false)));
        mentorCell = td(pick);
      }
      let sinceCell = td(p.staffSince ? day(p.staffSince) : '—');
      if (h.canEdit) {
        const d = document.createElement('input');
        d.type = 'date';
        d.setAttribute('aria-label', `Staff since, ${p.name}`);
        if (p.staffSince) d.value = new Date(p.staffSince).toISOString().slice(0, 10);
        d.addEventListener('change', () => post('/api/hub', { op: 'since', robloxId: p.robloxId, date: d.value }).catch((err) => toast(err.message, false)));
        sinceCell = td(d);
      }
      tr.append(nameCell, td(p.roleName || String(p.rank)), td(p.languages.join(', ') || '—'), td(p.availability || '—'), mentorCell, sinceCell, td(`💙 ${p.kudos}${p.noShows ? ` · ❗ ${p.noShows} missed` : ''}${p.linked ? '' : ' · not /verify-ed'}`));
      return tr;
    }));
    if (!rows.length) {
      const tr = document.createElement('tr');
      const c = document.createElement('td');
      c.colSpan = 7;
      c.className = 'empty';
      c.textContent = 'No staff yet.';
      tr.append(c);
      body.append(tr);
    }
  }

  function replyRow(r = { name: '', text: '' }) {
    const box = el('div', '', 'reply-row');
    const name = Object.assign(document.createElement('input'), { value: r.name, placeholder: 'Name, e.g. Greeting', maxLength: 50 });
    name.className = 'reply-name';
    const text = Object.assign(document.createElement('textarea'), { value: r.text, rows: 2, placeholder: 'Hi {name}! Thanks for opening a ticket…', maxLength: 1800 });
    text.className = 'reply-text';
    box.dataset.id = r.id || '';
    box.append(name, text, button('Remove', () => box.remove()));
    return box;
  }
  function renderReplies(list) {
    if ($('hubReplies').contains(document.activeElement)) return;
    $('hubReplies').replaceChildren(...list.map(replyRow));
  }

  function wireHub() {
    $('hubStaffFilter').addEventListener('input', renderHubStaff);
    $('hubHandoverForm').addEventListener('submit', (e) => {
      e.preventDefault();
      post('/api/hub', { op: 'handover', note: $('hubHandoverNote').value }, loadHub).then(() => { $('hubHandoverNote').value = ''; }).catch((err) => toast(err.message, false));
    });
    $('hubRosterNow').addEventListener('click', () => post('/api/hub', { op: 'roster' }, loadHub).catch((err) => toast(err.message, false)));
    $('hubRulesSave').addEventListener('click', () => post('/api/hub', { op: 'rules', text: $('hubRules').value }, loadHub).catch((err) => toast(err.message, false)));
    $('hubQuestionsSave').addEventListener('click', () => post('/api/hub', { op: 'questions', text: $('hubQuestions').value }, loadHub).catch((err) => toast(err.message, false)));
    $('hubAskNow').addEventListener('click', () => post('/api/hub', { op: 'ask' }).catch((err) => toast(err.message, false)));
    $('hubDigestNow').addEventListener('click', () => post('/api/hub', { op: 'digest' }).catch((err) => toast(err.message, false)));
    $('hubReplyAdd').addEventListener('click', () => $('hubReplies').append(replyRow()));
    $('hubRepliesSave').addEventListener('click', () => {
      const replies = [...$('hubReplies').querySelectorAll('.reply-row')].map((b) => ({ id: b.dataset.id || undefined, name: b.querySelector('.reply-name').value, text: b.querySelector('.reply-text').value }));
      $('hubReplies').replaceChildren();
      post('/api/hub', { op: 'replies', replies }, loadHub).catch((err) => { toast(err.message, false); loadHub(); });
    });
  }


  // ---------------------------------------------------------- v35: approvals

  async function loadApprovals() {
    const r = await api('/api/approvals');
    $('approvalsOff').hidden = r.on;
    fill($('apWaiting'), r.waiting, (x) => {
      const item = li(el('strong', x.summary), el('br'), ...(window.PERSONAL ? [window.PERSONAL.avatar(x.by, 'tiny')] : []), el('span', `Asked by ${x.by}, ${when(x.at)}`, 'muted small'));
      item.classList.add('block');
      const actions = el('div', '', 'buttons');
      if (x.canDecide) {
        actions.append(
          button('Approve', () => (confirm(`Approve and do this now?\n\n${x.summary}`) ? post('/api/approvals', { op: 'approve', id: x.id }, loadApprovals) : null), 'primary'),
          button('Deny', () => post('/api/approvals', { op: 'deny', id: x.id }, loadApprovals), 'warn'),
        );
      } else if (x.canCancel) {
        actions.append(el('span', 'Waiting for someone else to approve it. ', 'muted small'), button('Cancel', () => post('/api/approvals', { op: 'cancel', id: x.id }, loadApprovals)));
      } else {
        actions.append(el('span', 'Only someone with the right permission (not the person who asked) can approve it.', 'muted small'));
      }
      item.append(actions);
      return item;
    }, 'Nothing waiting.');
    const icon = { approved: '✅', denied: '❌', cancelled: '↩️', expired: '⌛', running: '⏳' };
    fill($('apRecent'), r.recent, (x) => li(`${icon[x.status] || ''} ${x.summary} · asked by ${x.by} · ${x.status}${x.decidedBy && x.status !== 'expired' ? ` by ${x.decidedBy}` : ''}${x.decidedAt ? `, ${when(x.decidedAt)}` : ''}`), 'Nothing yet.');
  }

  // ---------------------------------------------------------- v35: bug reports

  async function loadBugs() {
    const r = await api('/api/bugs');
    $('bugsOff').hidden = r.on;
    const row = (b, open) => {
      const item = li(el('strong', `#${b.id} `), document.createTextNode(b.what), el('br'), el('span', `${b.robloxName ? `@${b.robloxName}` : b.discordName}${b.where ? ` · ${b.where}` : ''} · ${when(b.at)}`, 'muted small'));
      item.classList.add('block');
      item.dataset.commentId = String(b.id);
      if (b.steps) item.append(el('p', `Steps: ${b.steps}`, 'small appeal-text'));
      if (b.file) {
        const a = el('a', 'Screenshot / file');
        a.href = b.file;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        item.append(a);
      }
      if (!open) item.append(el('p', `${b.status === 'fixed' ? '✅ Fixed' : '⚪ Closed'} by ${b.decidedBy || '?'}${b.note ? ` · “${b.note}”` : ''}`, 'small muted'));
      const actions = el('div', '', 'buttons');
      const decide = async (status) => {
        const title = status === 'fixed' ? 'Message for the reporter (optional, sent in their DM):' : 'Note (optional):';
        const note = window.PERSONAL ? await window.PERSONAL.ask(title, 'appeal') : prompt(title, '');
        if (note === null) return null;
        return post('/api/bugs', { id: b.id, status, note }, loadBugs);
      };
      if (open) actions.append(button('Fixed', () => decide('fixed'), 'primary'), button('Close', () => decide('closed')));
      else actions.append(button('Re-open', () => post('/api/bugs', { id: b.id, status: 'open' }, loadBugs)));
      item.append(actions);
      return item;
    };
    fill($('bugsOpen'), r.open, (b) => row(b, true), 'No open bugs. 🎉');
    fill($('bugsDone'), r.done, (b) => row(b, false), 'None yet.');
    if (window.PERSONAL) {
      window.PERSONAL.attachComments($('bugsOpen'), 'bug').catch(() => {});
      window.PERSONAL.attachComments($('bugsDone'), 'bug').catch(() => {});
    }
  }

  // ---------------------------------------------------------- v35: partners

  function resetPartnerForm() {
    for (const id of ['ptId', 'ptName', 'ptLink', 'ptAd', 'ptRenew', 'ptContact']) $(id).value = '';
    $('ptEvery').value = '7';
    $('ptFormTitle').textContent = 'Add a partner';
    $('ptCancel').hidden = true;
  }

  async function loadPartners() {
    const r = await api('/api/partners');
    $('partnersOff').hidden = r.on;
    fill($('ptList'), r.partners, (p) => {
      const item = li(el('strong', p.name), p.link ? ` · ${p.link}` : '', el('br'), el('span', `${p.everyDays ? `Ad every ${p.everyDays} day${p.everyDays === 1 ? '' : 's'}` : 'No scheduled ad'}${p.lastPosted ? ` · last posted ${when(p.lastPosted)}` : ''}${p.renew ? ` · renew by ${new Date(p.renew).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`, 'muted small'));
      item.classList.add('block');
      const actions = el('div', '', 'buttons');
      actions.append(
        button('Edit', () => {
          $('ptId').value = p.id;
          $('ptName').value = p.name;
          $('ptLink').value = p.link || '';
          $('ptAd').value = p.ad || '';
          $('ptEvery').value = String(p.everyDays || 0);
          $('ptRenew').value = p.renew ? new Date(p.renew).toISOString().slice(0, 10) : '';
          $('ptContact').value = p.contact || '';
          $('ptFormTitle').textContent = `Edit ${p.name}`;
          $('ptCancel').hidden = false;
          $('ptName').focus();
        }),
        button('Post ad now', () => post('/api/partners', { op: 'post', id: p.id }, loadPartners)),
        button('Remove', () => (confirm(`Remove ${p.name}?`) ? post('/api/partners', { op: 'remove', id: p.id }, loadPartners) : null), 'warn'),
      );
      item.append(actions);
      return item;
    }, 'No partners yet.');
  }

  function wirePartners() {
    $('ptCancel').addEventListener('click', resetPartnerForm);
    $('ptForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await post('/api/partners', { op: 'save', id: $('ptId').value, name: $('ptName').value, link: $('ptLink').value, ad: $('ptAd').value, everyDays: Number($('ptEvery').value), renew: $('ptRenew').value, contact: $('ptContact').value }, loadPartners);
        resetPartnerForm();
      } catch (err) {
        toast(err.message, false);
      }
    });
  }

  // ---------------------------------------------------------- v35: specials, scheduled restarts, staff-only mode

  // v50.1: the booking boxes say "UK time", so they use UK time whatever time zone the phone is in
  const ukPartsOf = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const toUkInput = (ms) => { const q = ukPartsOf(ms); return `${q.year}-${q.month}-${q.day}T${q.hour === '24' ? '00' : q.hour}:${q.minute}`; };
  const fromUkInput = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(v || ''));
    if (!m) return NaN;
    const want = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
    let guess = want;
    for (let i = 0; i < 3; i++) {
      const q = ukPartsOf(guess);
      const shown = Date.UTC(Number(q.year), Number(q.month) - 1, Number(q.day), Number(q.hour) % 24, Number(q.minute));
      if (shown === want) break;
      guess += want - shown;
    }
    return guess;
  };
  /** Tomorrow at this UK time, for the booking boxes. */
  const tomorrowUk = (hhmm) => toUkInput(fromUkInput(`${toUkInput(Date.now() + 86_400_000).slice(0, 10)}T${hhmm}`));
  const ukWhen = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function specialRow(x = {}) {
    const row = el('div', '', 'sp-row');
    const name = Object.assign(document.createElement('input'), { maxLength: 40, placeholder: 'e.g. Pumpkin latte', value: x.name || '', className: 'sp-name' });
    const price = Object.assign(document.createElement('input'), { type: 'number', min: 0, max: 100000, placeholder: 'Price', value: x.price ? String(x.price) : '', className: 'sp-price' });
    const note = Object.assign(document.createElement('input'), { maxLength: 80, placeholder: 'Short description (optional)', value: x.note || '', className: 'sp-note' });
    name.setAttribute('aria-label', 'Special name');
    price.setAttribute('aria-label', 'Price in cafe currency');
    note.setAttribute('aria-label', 'Description');
    const del = el('button', 'Remove');
    del.type = 'button';
    del.addEventListener('click', () => row.remove());
    row.append(name, price, note, del);
    return row;
  }
  const specialsFromForm = () => [...$('spItems').querySelectorAll('.sp-row')].map((r) => ({ name: r.querySelector('.sp-name').value, price: Number(r.querySelector('.sp-price').value) || 0, note: r.querySelector('.sp-note').value })).filter((x) => x.name.trim());

  async function loadCafeGame() {
    const r = await api('/api/cafegame');
    // specials
    $('specialsCard').hidden = !r.specials.on || !r.specials.canEdit;
    $('spTitle').value = r.specials.title || '';
    $('spItems').replaceChildren(...(r.specials.items && r.specials.items.length ? r.specials.items.map(specialRow) : [specialRow()]));
    $('spUpdated').textContent = r.specials.updated ? `Last changed ${when(r.specials.updated)}${r.specials.by ? ` by ${r.specials.by}` : ''}.` : '';
    // restarts
    $('restartsCard').hidden = !r.restarts.on || !r.restarts.canEdit;
    if ($('rsPreset').options.length === 0) {
      $('rsPreset').replaceChildren(...r.restarts.presets.map((p) => Object.assign(el('option', p.label), { value: p.key })), Object.assign(el('option', 'Write my own'), { value: 'custom' }));
      $('rsSeconds').replaceChildren(...r.restarts.countdowns.map((n) => Object.assign(el('option', `${n} seconds`), { value: String(n) })));
      $('rsSeconds').value = '30';
      $('rsAt').value = tomorrowUk('07:00');
    }
    fill($('rsList'), r.restarts.list, (x) => {
      const item = li(el('strong', ukWhen(x.at)), ` · ${x.repeat === 'none' ? 'once' : x.repeat} · ${x.seconds}s countdown · booked by ${x.by}`);
      item.append(button('Cancel', () => post('/api/cafegame', { op: 'cancelrestart', id: x.id }, loadCafeGame), 'warn'));
      return item;
    }, 'No restarts booked.');
    // staff-only
    $('lockCard').hidden = !r.lock.on || !r.lock.canEdit;
    const on = r.lock.state && r.lock.state.on;
    $('lockState').textContent = on ? `🔒 Staff only right now (rank ${r.lock.state.minRank} and above)${r.lock.state.by ? `, since ${r.lock.state.by} turned it on` : ''}.` : '🔓 Open to everyone.';
    $('lockOn').hidden = Boolean(on);
    $('lockOff').hidden = !on;
    // v50: booked staff-only changes
    if (!$('lbAt').value) {
      $('lbAt').value = tomorrowUk('18:00');
    }
    fill($('lockBookList'), r.lockBookings || [], (x) => {
      const item = li(el('strong', ukWhen(x.at)), ` · ${x.on ? '🔒 staff only' : '🔓 open to everyone'} · ${x.repeat === 'none' ? 'once' : x.repeat} · booked by ${x.by}`);
      item.append(button('Cancel', () => post('/api/cafegame', { op: 'cancellock', id: x.id }, loadCafeGame), 'warn'));
      return item;
    }, 'Nothing booked.');
  }

  function wireCafeGame() {
    $('spAdd').addEventListener('click', () => {
      if ($('spItems').children.length >= 6) return toast('Up to 6 specials.', false);
      $('spItems').append(specialRow());
      return undefined;
    });
    $('spSave').addEventListener('click', () => post('/api/cafegame', { op: 'specials', title: $('spTitle').value, items: specialsFromForm(), announce: $('spAnnounce').checked }, loadCafeGame).catch((err) => toast(err.message, false)));
    $('spClear').addEventListener('click', () => (confirm('Clear all specials?') ? post('/api/cafegame', { op: 'specials', title: $('spTitle').value, items: [] }, loadCafeGame).catch((err) => toast(err.message, false)) : null));
    $('rsPreset').addEventListener('change', () => { $('rsCustomField').hidden = $('rsPreset').value !== 'custom'; });
    $('restartForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const at = fromUkInput($('rsAt').value);
      if (!Number.isFinite(at)) return toast('Pick the date and time.', false);
      return post('/api/cafegame', { op: 'restart', at, repeat: $('rsRepeat').value, preset: $('rsPreset').value, customText: $('rsCustom').value, seconds: Number($('rsSeconds').value) }, loadCafeGame).catch((err) => toast(err.message, false));
    });
    $('lockOn').addEventListener('click', () => (confirm('Only staff will be able to join the game. Customers in it now may be sent out. Continue?') ? post('/api/cafegame', { op: 'lock', on: true, message: $('lockMsg').value }, loadCafeGame).catch((err) => toast(err.message, false)) : null));
    $('lockOff').addEventListener('click', () => post('/api/cafegame', { op: 'lock', on: false }, loadCafeGame).catch((err) => toast(err.message, false)));
    $('lockBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const at = fromUkInput($('lbAt').value);
      if (!Number.isFinite(at)) return toast('Pick the date and time.', false);
      return post('/api/cafegame', { op: 'booklock', at, on: $('lbOn').value === 'on', message: $('lockMsg').value, repeat: $('lbRepeat').value }, loadCafeGame).catch((err) => toast(err.message, false));
    });
  }

  // ---------------------------------------------------------- page visits

  async function visit(page) {
    if (page === 'account') await Promise.all([loadTwoStep(), loadDevices(), loadPush()]);
    if (page === 'profile' && profileName) await loadProfile(profileName);
    if (page === 'promotions') await loadPromotions();
    if (page === 'appeals') await loadAppeals();
    if (page === 'approvals') await loadApprovals();
    if (page === 'bugs') await loadBugs();
    if (page === 'partners') await loadPartners();
    if (page === 'game') await loadCafeGame().catch(() => {});
    if (page === 'training') await loadTraining();
    if (page === 'activity') await Promise.all([loadInactive(), loadScorecards().catch((err) => toast(err.message, false))]);
    if (page === 'announce') await loadScheduled();
    if (page === 'stats') await loadStats();
    if (page === 'hub') await loadHub();
  }

  function start() {
    wireTwoStep();
    wirePush();
    wireProfile();
    wirePromotions();
    wirePartners();
    wireCafeGame();
    wireTraining();
    wireScheduled();
    wireExports();
    wireHub();
    $('signOutOthers').addEventListener('click', () => (confirm('Sign out everywhere except this device?') ? post('/api/devices', { op: 'others' }, loadDevices).catch((err) => toast(err.message, false)) : null));
    if ('serviceWorker' in navigator && window.isSecureContext) registration();
  }

  window.FEATURES = { visit, offerUndo, loadProfile, menuButton, afterOverview, bars };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
