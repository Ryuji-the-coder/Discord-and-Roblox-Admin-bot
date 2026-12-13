const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SRC } = require('./helpers');
const { loadCommands } = require(path.join(SRC, 'index.js'));
const AR = require(path.join(SRC, 'features', 'accessRules.js'));
const { PERMISSIONS } = require(path.join(SRC, 'dashboardUsers.js'));

const commands = loadCommands();

test('every Discord command loads and can be sent to Discord', () => {
  assert.ok(commands.size > 20, `only ${commands.size} commands loaded`);
  assert.ok(commands.size <= 100, 'Discord allows at most 100 slash commands per server');
  for (const [name, cmd] of commands) {
    assert.equal(typeof cmd.execute, 'function', `/${name} has no execute()`);
    const json = cmd.data.toJSON();
    assert.equal(json.name, name);
    if (json.description !== undefined) assert.ok(json.description.length <= 100, `/${name} description is too long`);
    const walk = (opts, where) => {
      for (const o of opts || []) {
        if (o.description !== undefined) assert.ok(o.description.length >= 1 && o.description.length <= 100, `${where} ${o.name}: description length`);
        assert.match(o.name, /^[-_\p{L}\p{N}]{1,32}$/u, `${where} option name "${o.name}"`);
        walk(o.options, `${where} ${o.name}`);
      }
    };
    walk(json.options, `/${name}`);
  }
});

test('the whole command list fits in Discord\'s size limit', () => {
  const size = JSON.stringify([...commands.values()].map((c) => c.data.toJSON())).length;
  assert.ok(size < 8000 * 100, `command list is ${size} characters`);
});

test('every tick-box command is a real command and a real permission', () => {
  for (const [cmd, perm] of Object.entries(AR.COMMAND_PERMS)) {
    assert.ok(commands.has(cmd), `${cmd} is not a command`);
    assert.ok(PERMISSIONS.some((p) => p.key === perm), `${perm} is not a permission`);
  }
});

test('commands with autocomplete have an autocomplete handler', () => {
  for (const [name, cmd] of commands) {
    const hasAuto = JSON.stringify(cmd.data.toJSON()).includes('"autocomplete":true');
    if (hasAuto) assert.equal(typeof cmd.autocomplete, 'function', `/${name} uses autocomplete but has no handler`);
  }
});
