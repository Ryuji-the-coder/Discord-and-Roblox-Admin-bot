'use strict';

/** Translation (DeepL), the sales tracker and owner alerts. */

const { UserError } = require('../errors');
const C = require('../staffplus/common');
const { xs } = require('./store');

const { esc, DAY } = C;

// ---------------------------------------------------------------- translation

const LANGUAGES = [
  ['EN-GB', 'English'], ['ES', 'Spanish'], ['PT-BR', 'Portuguese (Brazil)'], ['FR', 'French'], ['DE', 'German'], ['IT', 'Italian'], ['NL', 'Dutch'],
  ['PL', 'Polish'], ['TR', 'Turkish'], ['RU', 'Russian'], ['UK', 'Ukrainian'], ['ID', 'Indonesian'], ['JA', 'Japanese'], ['KO', 'Korean'],
  ['ZH-HANS', 'Chinese (simplified)'], ['AR', 'Arabic'], ['SV', 'Swedish'], ['RO', 'Romanian'], ['FI', 'Finnish'], ['DA', 'Danish'],
  ['NB', 'Norwegian'], ['CS', 'Czech'], ['HU', 'Hungarian'], ['EL', 'Greek'], ['BG', 'Bulgarian'],
];
const LANG_NAMES = Object.fromEntries([...LANGUAGES, ['EN', 'English'], ['PT', 'Portuguese'], ['ZH', 'Chinese']].map(([k, v]) => [k, v]));

/** Translates text with DeepL. Returns { text, from }. */
async function translate(ctx, text, target = 'EN-GB', fetchImpl = globalThis.fetch) {
  const key = C.rootOf(ctx).config.deeplKey;
  if (!key) throw new UserError('Translation needs a DeepL key: ask the owner to add DEEPL_API_KEY to settings.txt.');
  const words = String(text || '').trim();
  if (!words) throw new UserError('There are no words to translate in that message.');
  const host = /:fx$/.test(key) ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const res = await fetchImpl(`${host}/v2/translate`, {
    method: 'POST',
    headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: [words.slice(0, 3000)], target_lang: target }),
    signal: AbortSignal.timeout ? AbortSignal.timeout(15_000) : undefined,
  }).catch(() => null);
  if (!res) throw new UserError("Couldn't reach the translation service. Try again in a moment.");
  if (res.status === 403) throw new UserError('The DeepL key in settings.txt was refused. Check it was copied correctly.');
  if (res.status === 456) throw new UserError("This month's free translation allowance has been used up. It resets next month.");
  if (!res.ok) throw new UserError(`The translation service had a problem (${res.status}). Try again in a moment.`);
  const data = await res.json().catch(() => null);
  const t = data && Array.isArray(data.translations) ? data.translations[0] : null;
  if (!t) throw new UserError('The translation came back empty.');
  return { text: String(t.text), from: LANG_NAMES[String(t.detected_source_language || '').toUpperCase()] || t.detected_source_language || '?' };
}

// ---------------------------------------------------------------- sales tracker

/** Reads new group sales and adds them to the daily totals. Returns how many new sales were counted. */
async function updateSales(ctx, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('sales')) return 0;
  const store = xs(ctx);
  const seen = new Set(store.sales.seen);
  let cursor = '';
  let added = 0;
  for (let page = 0; page < 10; page++) {
    const { sales, cursor: next } = await root.roblox.getGroupSales(cursor);
    let reachedOld = false;
    for (const t of sales) {
      const id = String(t.idHash || t.id || `${t.created}:${t.agent && t.agent.id}:${t.details && t.details.id}`);
      if (seen.has(id)) {
        reachedOld = true;
        continue;
      }
      if (t.isPending) continue; // counted when Roblox finishes it
      seen.add(id);
      store.sales.seen.push(id);
      const at = Date.parse(t.created) || now;
      if (now - at > 400 * DAY) continue;
      const day = C.londonParts(at).date;
      const d = (store.sales.days[day] = store.sales.days[day] || { robux: 0, count: 0, items: {} });
      const amount = Number(t.currency && t.currency.amount) || 0;
      const name = String((t.details && t.details.name) || 'Unknown item').slice(0, 60);
      d.robux += amount;
      d.count += 1;
      const it = (d.items[name] = d.items[name] || { count: 0, robux: 0, type: (t.details && t.details.type) || '' });
      it.count += 1;
      it.robux += amount;
      added += 1;
    }
    // The first time, only look back one page (Roblox only lets us read recent sales quickly)
    if (reachedOld || !next || (!store.sales.started && page === 0)) break;
    cursor = next;
  }
  store.sales.started = store.sales.started || now;
  store.save();
  return added;
}

function salesSummary(ctx, now = Date.now()) {
  const store = xs(ctx);
  const day = (offset) => C.londonParts(now - offset * DAY).date;
  const sum = (n) => {
    let robux = 0;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const d = store.sales.days[day(i)];
      if (d) {
        robux += d.robux;
        count += d.count;
      }
    }
    return { robux, count };
  };
  const items = {};
  for (let i = 0; i < 30; i++) {
    const d = store.sales.days[day(i)];
    if (!d) continue;
    for (const [name, it] of Object.entries(d.items)) {
      const x = (items[name] = items[name] || { name, count: 0, robux: 0, type: it.type });
      x.count += it.count;
      x.robux += it.robux;
    }
  }
  return {
    on: C.rootOf(ctx).addons.enabled('sales'),
    since: store.sales.started || null,
    today: sum(1),
    week: sum(7),
    month: sum(30),
    days: Array.from({ length: 30 }, (_, i) => { const k = day(29 - i); const d = store.sales.days[k]; return { day: k, robux: d ? d.robux : 0, count: d ? d.count : 0 }; }),
    top: Object.values(items).sort((a, b) => b.robux - a.robux).slice(0, 10),
  };
}

async function postDailySales(ctx, client, now = Date.now()) {
  const root = C.rootOf(ctx);
  if (!root.addons.enabled('sales')) return false;
  const channelId = root.addons.settings('sales').dailyChannelId;
  if (!channelId) return false;
  const t = C.londonParts(now);
  if (t.hh < 9 || xs(ctx).sales.lastPostedDate === t.date) return false;
  xs(ctx).sales.lastPostedDate = t.date;
  xs(ctx).save();
  const y = C.londonParts(now - DAY).date;
  const d = xs(ctx).sales.days[y] || { robux: 0, count: 0, items: {} };
  const top = Object.entries(d.items).sort((a, b) => b[1].robux - a[1].robux).slice(0, 5).map(([n, it]) => `• ${esc(n)}: ${it.count} sold, ${it.robux.toLocaleString('en-GB')} R$`);
  await C.post(client, channelId, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle(`💰 Sales yesterday (${C.dayText(now - DAY)})`).setDescription(`**${d.robux.toLocaleString('en-GB')} Robux** from ${d.count} sale${d.count === 1 ? '' : 's'}.${top.length ? `\n\n${top.join('\n')}` : ''}\n\nRoblox keeps its share and holds sales as pending for a few days before they reach group funds.`)] }, { keep: 720 });
  return true;
}

// ---------------------------------------------------------------- owner alerts

const failed = []; // times of failed logins (this run)

/** Called for every admin log entry. Tells the owner about other people's changes. */
async function onRecord(ctx, client, entry, { isOwner }) {
  const root = C.rootOf(ctx);
  if (!root.addons || !root.addons.enabled('owneralerts')) return null;
  const s = root.addons.settings('owneralerts');
  let text = null;
  if (/wrong password|too many|failed/i.test(entry.what) && !entry.ok) {
    failed.push(entry.at);
    while (failed.length && entry.at - failed[0] > 3600_000) failed.shift();
    if (s.failedLogins > 0 && failed.length >= s.failedLogins && xs(ctx).once(`failed:${Math.floor(entry.at / 3600_000)}`)) text = `🔐 **${failed.length} failed logins** in the last hour (latest: ${esc(entry.who || '?')}). If that isn't you or your staff, someone may be guessing passwords.`;
  } else if (entry.ok && !isOwner(entry.who) && ((s.settings && entry.kind === 'settings') || (s.accounts && entry.kind === 'accounts'))) {
    text = `**${esc(entry.who)}** · ${esc(entry.what)}${entry.details ? `\n${esc(entry.details).slice(0, 500)}` : ''}`;
  }
  if (!text) return null;
  const owner = typeof root.ownerDiscordId === 'function' ? root.ownerDiscordId() : null;
  if (owner) await C.dm(client, owner, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.info).setTitle('🔔 Owner alert').setDescription(text).setTimestamp(entry.at)] }, { keep: 1440 });
  if (root.push && root.ownerName) await root.push.notify('logins', { title: 'Dashboard change', body: text.replace(/\*\*/g, '').slice(0, 180), url: '/#adminlog' }, { allowed: (a) => String(a).toLowerCase() === String(root.ownerName()).toLowerCase() }).catch(() => {});
  return text;
}

module.exports = { LANGUAGES, translate, updateSales, salesSummary, postDailySales, onRecord };
