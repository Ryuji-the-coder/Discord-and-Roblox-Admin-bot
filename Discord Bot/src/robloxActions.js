'use strict';

const { UserError } = require('./errors');
const { nextRole, prevRole, findRole } = require('./ranks');
const { COLORS, NO_REASON, embed, robloxName, safeText, sendLog } = require('./util');

/** Looks up the Roblox user typed into the command, their group role, and the bot's own rank. */
async function loadTarget(ctx, input) {
  const user = await ctx.roblox.resolveUser(input);
  if (!user) {
    throw new UserError(`I couldn't find a Roblox user called "${safeText(input, 40)}". Check the spelling, or use their user ID.`);
  }
  const [role, bot] = await Promise.all([ctx.roblox.getMembership(user.id), ctx.roblox.getBotStanding()]);
  return { user, role, bot };
}

/** Throws if the bot must not act on this member. */
function assertManageable(ctx, target) {
  const { user, role, bot } = target;
  if (String(user.id) === String(bot.id)) throw new UserError("That's the bot account itself.");
  if (!role) return;
  if (role.rank >= bot.rank) {
    throw new UserError(
      `${robloxName(user)} is **${safeText(role.name)}** (rank ${role.rank}). The bot account is rank ${bot.rank} and Roblox only lets it manage members ranked below it.`,
    );
  }
  const guarded = ctx.config.protectedRanks;
  if (guarded.includes(role.rank)) {
    throw new UserError(
      `${robloxName(user)} is **${safeText(role.name)}** (rank ${role.rank}), which is a protected rank. Members at protected ranks (${guarded.join(', ')}) can't be changed, kicked or banned through the bot.`,
    );
  }
}

/** Throws if the bot must not hand out this role. */
function assertAssignable(ctx, target, newRole) {
  const { bot } = target;
  if (newRole.rank >= bot.rank) {
    throw new UserError(`**${safeText(newRole.name)}** is rank ${newRole.rank}. The bot account is rank ${bot.rank} and can only give ranks below its own.`);
  }
  const guarded = ctx.config.protectedRanks;
  if (guarded.includes(newRole.rank)) {
    throw new UserError(`**${safeText(newRole.name)}** (rank ${newRole.rank}) is a protected rank. Protected ranks (${guarded.join(', ')}) can't be given through the bot.`);
  }
}

function requireMember(target) {
  if (!target.role) throw new UserError(`${robloxName(target.user)} is not in the group.`);
}

const RANK_WORDING = {
  promote: { title: 'Promoted', color: COLORS.ok },
  demote: { title: 'Demoted', color: COLORS.warn },
  set: { title: 'Rank changed', color: COLORS.info },
};

/**
 * Shared by /promote, /demote and /setrank. Expects a deferred reply.
 * mode: 'promote' | 'demote' | 'set'  (for 'set', pass rankQuery)
 */
async function changeRank(interaction, ctx, { mode, rankQuery }) {
  const reason = interaction.options.getString('reason') || NO_REASON;
  const target = await loadTarget(ctx, interaction.options.getString('user', true));
  requireMember(target);
  assertManageable(ctx, target);

  const roles = await ctx.roblox.getRoles();
  const current = target.role;
  let newRole;

  if (mode === 'promote') {
    newRole = nextRole(roles, current.rank);
    if (!newRole) throw new UserError(`${robloxName(target.user)} is already at the highest rank (**${safeText(current.name)}**).`);
  } else if (mode === 'demote') {
    newRole = prevRole(roles, current.rank);
    if (!newRole) throw new UserError(`${robloxName(target.user)} is already at the lowest rank (**${safeText(current.name)}**). Use /groupkick to remove them from the group.`);
  } else {
    newRole = findRole(roles, rankQuery);
    if (!newRole) throw new UserError(`I couldn't match "${safeText(rankQuery, 40)}" to one rank in the group. Pick one from the list that appears as you type, or run /ranks to see them all.`);
    if (String(newRole.id) === String(current.id)) throw new UserError(`${robloxName(target.user)} is already **${safeText(current.name)}**.`);
  }
  assertAssignable(ctx, target, newRole);

  await ctx.roblox.setRole(target.user.id, newRole.id);
  // v50: can be undone from the Bot log
  undoable(ctx, interaction, 'rank', { userId: target.user.id, name: target.user.name, roleId: current.id, roleName: current.name, toRoleId: newRole.id }, `rank change for @${target.user.name}`);

  const wording = RANK_WORDING[mode];
  const change = `${safeText(current.name)} (${current.rank}) → **${safeText(newRole.name)}** (${newRole.rank})`;
  const headshot = await ctx.roblox.getHeadshot(target.user.id).catch(() => null);
  const result = embed(wording.color, wording.title, `${robloxName(target.user)}\n${change}`)
    .addFields({ name: 'Reason', value: safeText(reason, 300) })
    .setFooter({ text: `By ${interaction.user.tag}` });
  if (headshot) result.setThumbnail(headshot);

  await interaction.editReply({ embeds: [result] });
  await record(ctx, interaction, target.user, { action: wording.title, details: change, reason, color: wording.color });
}

/**
 * Records a Roblox action in two places: the Discord log channel, and that
 * Roblox user's saved history (shown by /history).
 * action is a short label such as "Promoted" or "Kicked". scope is the heading
 * used in the log channel ("Roblox group" or "Roblox game").
 */
/** v50: saves what's needed to undo a Discord command's action from the Bot log. */
function undoable(ctx, interaction, kind, data, label) {
  try {
    const root = ctx.rootCtx || ctx;
    if (root.undo) root.undo.add(`discord:${interaction.user.id}`, kind, data, label);
  } catch {
    // never stop an action over this
  }
}
const UNDO_FOR = { Banned: 'groupban', 'Temporarily banned': 'groupban', 'Banned from the game': 'gameban', 'Strike given': 'strike' };

async function record(ctx, interaction, user, { action, details, reason, color, scope = 'Roblox group' }) {
  if (UNDO_FOR[action]) {
    const kind = UNDO_FOR[action];
    const data = { userId: user.id, name: user.name };
    if (kind === 'strike') Object.assign(data, { at: Date.now() - 15_000, byId: interaction.user.id });
    undoable(ctx, interaction, kind, data, `${action.toLowerCase()} for @${user.name}`);
  }
  try {
    ctx.history.add(user.id, {
      action,
      details: details || '',
      reason: reason || '',
      name: user.name,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
    });
  } catch (err) {
    console.warn(`[history] Couldn't save the history entry: ${err.message}`);
  }
  await sendLog(ctx, interaction, {
    action: `${scope}: ${action.toLowerCase()}`,
    target: `${robloxName(user)}\nID ${user.id}`,
    details,
    reason,
    color,
  });
}

/** Finds the Roblox user typed into a command, or throws a friendly "not found". */
async function findUser(ctx, input) {
  const user = await ctx.roblox.resolveUser(input);
  if (!user) {
    throw new UserError(`I couldn't find a Roblox user called "${safeText(input, 40)}". Check the spelling, or use their user ID.`);
  }
  return user;
}

/** Throws a friendly message if the /game commands have not been set up in settings.txt. */
function requireGame(ctx) {
  if (!ctx.cloud || !ctx.cloud.configured) {
    throw new UserError("The game commands aren't set up yet. Add ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID to settings.txt (START-HERE.md, Step 6), then restart the bot.");
  }
}

module.exports = { loadTarget, assertManageable, assertAssignable, requireMember, changeRank, record, findUser, requireGame };
