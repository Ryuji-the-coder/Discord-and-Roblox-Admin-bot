'use strict';

/**
 * Posting the group shout. Roblox moved the shout endpoint to
 * apis.roblox.com/legacy-groups, which takes the bot account's login or the
 * Open Cloud API key. Tries the login first, then the API key.
 */

const { UserError } = require('./errors');

async function postShout(ctx, message) {
  let loginError;
  try {
    return await ctx.roblox.setShout(message);
  } catch (err) {
    loginError = err;
  }
  if (ctx.cloud && ctx.cloud.configured && ctx.config.groupId) {
    try {
      return await ctx.cloud.request('PATCH', `/legacy-groups/v1/groups/${ctx.config.groupId}/status`, { message: String(message) });
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        throw new UserError('Roblox refused the group shout. Either give the bot account\'s rank "Post group shout" (group > Configure > Roles), or add the group shout permission to your API key: Creator Hub > Open Cloud > API Keys > your key > Add API System > Groups (legacy-group) > tick write/manage for your group > Save.');
      }
      if (err.status !== 404) throw err;
    }
  }
  throw loginError;
}

module.exports = { postShout };
