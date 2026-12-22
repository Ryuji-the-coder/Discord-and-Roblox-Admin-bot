'use strict';

/** The dashboard's extra features (v22): stores, background jobs and staff notifications. */

const { SecurityStore } = require('./security');
const { PromotionStore, TrainingStore } = require('./staff');
const { ScheduledStore } = require('./scheduled');
const { StatsStore, samplePlayers } = require('./stats');
const { PushStore } = require('./push');
const { UndoStore } = require('./undo');

function ensureFeatureStores(ctx) {
  const root = ctx.rootCtx || ctx;
  if (!root.security) root.security = new SecurityStore();
  if (!root.promotions) root.promotions = new PromotionStore();
  if (!root.training) root.training = new TrainingStore();
  if (!root.scheduled) root.scheduled = new ScheduledStore();
  if (!root.stats) root.stats = new StatsStore();
  if (!root.push) root.push = new PushStore();
  if (!root.undo) root.undo = new UndoStore(require('node:path').join(require('../listStore').DATA_DIR, 'undo.json'));
  return ctx;
}

/** Repeats a job, never overlapping, never crashing the bot. */
function every(ms, name, fn, runNow = true) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch (err) {
      console.warn(`[${name}] ${err.message}`);
    } finally {
      busy = false;
    }
  };
  if (runNow) setTimeout(run, 5_000).unref();
  const t = setInterval(run, ms);
  t.unref();
  return t;
}

/** Player counts for the Stats page, every 10 minutes. */
function startFeatureJobs(ctx) {
  return [every(10 * 60_000, 'stats', () => samplePlayers(ctx))];
}

/** Phone notification for staff who want this topic (set up by the dashboard). */
function notifyStaff(ctx, topic, message) {
  const root = ctx.rootCtx || ctx;
  if (typeof root.notifyStaff === 'function') root.notifyStaff(topic, message);
}

module.exports = { ensureFeatureStores, startFeatureJobs, notifyStaff, every };
