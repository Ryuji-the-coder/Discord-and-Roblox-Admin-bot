'use strict';

/** v42: timed jobs for the new features (each one checks its own add-on). */

const F = require('./features');

function startBig(ctx, client, every) {
  every(10 * 60_000, 'player history', async () => {
    if (ctx.addons.enabled('playerhistory')) await F.samplePlayers(ctx);
  });
  every(60_000, 'daily report', () => F.dailyReport(ctx, client), false);
  every(30 * 60_000, 'mod alerts', () => F.modAlerts(ctx, client));
  every(60 * 60_000, 'member growth', async () => {
    if (ctx.addons.enabled('playerhistory')) await require('../team').sampleGrowth(ctx, client);
  });
}

module.exports = { startBig };
