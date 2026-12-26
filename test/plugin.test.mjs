import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, name, inject } from '../index.js';

test('plugin registers its agent tool and /downgrade command', async () => {
  assert.equal(name, 'dsh-downgrade');
  assert.deepEqual(inject, ['tools']);
  const tools = [];
  const commands = [];
  let effectSeen = false;
  const ctx = {
    tools: { register: (tool) => tools.push(tool) },
    inject: (services, callback) => {
      if (services[0] === 'webServer') {
        callback({
          webServer: { host: '127.0.0.1', register: () => () => {} },
          effect: (factory) => factory(),
        });
        return;
      }
      assert.deepEqual(services, ['commands']);
      callback({ get: (service) => (service === 'commands' ? { register: (command) => commands.push(command) } : undefined) });
    },
    effect: (factory) => {
      effectSeen = true;
      const dispose = factory();
      if (typeof dispose === 'function') dispose();
    },
  };
  apply(ctx);
  assert.equal(effectSeen, true);
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, 'dsh_downgrade');
  assert.deepEqual(tools[0].parameters.properties.action.enum, ['list', 'downgrade', 'scan', 'report']);
  assert.equal(typeof tools[0].execute, 'function');
  assert.equal(commands.length, 1);
  assert.equal(commands[0].name, 'downgrade');
  assert.equal(typeof commands[0].handler, 'function');
  const help = await commands[0].handler({ rawInput: 'help' });
  assert.equal(help.kind, 'success');
  assert.match(help.text, /\/downgrade/);
});
