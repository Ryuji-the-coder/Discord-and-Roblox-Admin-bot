'use strict';

/**
 * Older versions wrote "(web dashboard)" next to the person's name in saved records
 * (history, strikes, leave, applications...). This takes it out once, at start-up,
 * so /history, /strikes and the log never show that the dashboard exists.
 */

function clean(value) {
  if (typeof value === 'string') {
    if (value === 'Web dashboard') return 'Staff team';
    return value.replace(/ \((?:via )?web dashboard\)/gi, '').replace(/^dashboard \((.+)\)$/i, '$1');
  }
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) value[k] = clean(value[k]);
    return value;
  }
  return value;
}

/** Cleans every store that has old dashboard labels. Returns how many stores changed. */
function hideDashboardLabels(ctx) {
  let changed = 0;
  for (const [name, field] of [['history', 'data'], ['strikes', 'data'], ['warnings', 'data'], ['tempBans', 'data'], ['loa', 'items'], ['applications', 'items'], ['tickets', 'items'], ['schedule', 'items'], ['moderators', 'data']]) {
    const store = ctx[name];
    if (!store || !store[field] || typeof store.save !== 'function') continue;
    const before = JSON.stringify(store[field]);
    if (!/web dashboard|"dashboard \(/i.test(before)) continue;
    store[field] = clean(JSON.parse(before));
    try {
      store.save();
      changed += 1;
    } catch (err) {
      console.warn(`[data] Couldn't tidy ${name}: ${err.message}`);
    }
  }
  return changed;
}

module.exports = { hideDashboardLabels, clean };
