'use strict';

/** An expected problem. Its message is shown to the Discord user as-is. */
class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

module.exports = { UserError };
