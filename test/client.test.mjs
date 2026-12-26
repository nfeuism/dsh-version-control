import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('client bundle registers the interactive version-control sidebar window for lazy-CJS loading', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let loaded = null;
  const window = { __ModuleLoader__: { load(entry) { loaded = entry; } } };
  const document = { baseURI: 'dsh-app://app/' };
  vm.runInNewContext(source, { window, document, URL, fetch: async () => { throw new Error('not called'); }, console, setTimeout, clearTimeout });

  assert.equal(loaded.id, 'dsh-version-control');
  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props || {}, children }; },
    useState(initial) { return [initial, () => {}]; },
    useEffect() {},
    useCallback(fn) { return fn; },
  };
  const mod = loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    throw new Error('unexpected client require: ' + name);
  });
  assert.equal(typeof mod.apply, 'function');
  assert.deepEqual(Array.from(mod.inject), ['slots']);

  const registrations = [];
  const injected = [];
  mod.apply({
    slots: {
      inject(name, callback) { injected.push(name); return callback(); },
      register(options, component) { registrations.push({ options, component }); return () => {}; },
    },
  });
  assert.deepEqual(injected, ['sidebar.panellist', 'main']);
  assert.equal(registrations.length, 2);
  const sidebar = registrations.find((entry) => entry.options.name === 'sidebar.panellist');
  const main = registrations.find((entry) => entry.options.name === 'main');
  assert.equal(sidebar.options.id, 'dsh-version-control');
  assert.equal(sidebar.options.label, '版本控制');
  assert.equal(typeof sidebar.options.order, 'number');
  assert.equal(main.options.key, 'dsh-version-control');
  assert.equal(typeof main.component, 'function');
  const icon = sidebar.component({ size: 16, active: true });
  assert.equal(icon.type, 'svg');
  assert.equal(icon.props.width, 16);
});
