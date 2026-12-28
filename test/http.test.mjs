import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { installHttpApi, allowPluginRequest } from '../lib/http.js';
import { platformSupport } from '../lib/runtime.js';

function buildAsar(version) {
  const content = Buffer.from(JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version }), 'utf8');
  const json = Buffer.from(JSON.stringify({ files: { 'package.json': { size: content.length, offset: '0' } } }), 'utf8');
  const paddedLength = Math.ceil(json.length / 4) * 4;
  const payloadSize = 4 + paddedLength;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(4 + payloadSize, 4);
  head.writeUInt32LE(payloadSize, 8);
  head.writeUInt32LE(json.length, 12);
  return Buffer.concat([head, json, Buffer.alloc(paddedLength - json.length), content]);
}

function mockRequest({ method = 'GET', headers = {}, body = '' } = {}) {
  const req = Readable.from(body === '' ? [] : [Buffer.from(body, 'utf8')]);
  req.method = method;
  req.headers = headers;
  return req;
}

function mockResponse() {
  return {
    status: null,
    headers: null,
    body: '',
    headersSent: false,
    writableEnded: false,
    setHeader() {},
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
      this.headersSent = true;
    },
    end(body) {
      this.body = body ?? '';
      this.writableEnded = true;
    },
  };
}

function setup(paths) {
  const routes = [];
  const disposers = [];
  const ctx = {
    inject(services, callback) {
      assert.deepEqual(services, ['webServer']);
      const host = {
        webServer: {
          host: '127.0.0.1',
          register(spec) {
            routes.push(spec);
            return () => {
              const index = routes.indexOf(spec);
              if (index >= 0) routes.splice(index, 1);
            };
          },
        },
        effect(factory) {
          const dispose = factory();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      };
      callback(host);
    },
  };
  installHttpApi(ctx, { paths });
  const byPath = (path) => routes.find((route) => route.path === path);
  return { routes, disposers, byPath };
}

async function call(route, options) {
  const req = mockRequest(options);
  const res = mockResponse();
  await route.handler(req, res);
  return { res, json: res.body ? JSON.parse(res.body) : null };
}

test('state route returns versions, pending task and report for same-origin requests', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-http-'));
  try {
    const resourcesDir = join(dir, 'resources');
    mkdirSync(resourcesDir, { recursive: true });
    writeFileSync(join(resourcesDir, 'app.asar'), buildAsar('0.3.0-rc.4'));
    const stateDir = join(dir, 'dsh-downgrade');
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, 'pending.json'), JSON.stringify({ status: 'done', targetVersion: '0.3.0-rc.4' }));
    writeFileSync(join(stateDir, 'last-report.json'), JSON.stringify({ targetVersion: '0.3.0-rc.4', entries: [] }));
    writeFileSync(join(stateDir, 'state.json'), JSON.stringify({ lastSeenVersion: '0.3.0-rc.4' }));
    const { routes, byPath, disposers } = setup({
      asarPath: join(resourcesDir, 'app.asar'),
      profileDir: join(dir, 'profiles', 'desktop'),
      dshHome: dir,
      pendingPath: join(stateDir, 'pending.json'),
      reportPath: join(stateDir, 'last-report.json'),
      statePath: join(stateDir, 'state.json'),
      logsDir: join(stateDir, 'logs'),
    });
    assert.deepEqual(routes.map((route) => route.path).sort(), [
      '/dsh-version/apply',
      '/dsh-version/preflight',
      '/dsh-version/scan',
      '/dsh-version/snapshot-option',
      '/dsh-version/snapshot-restore',
      '/dsh-version/state',
      '/dsh-version/versions',
    ]);
    const stateRoute = byPath('/dsh-version/state');
    const ok = await call(stateRoute, {
      method: 'GET',
      headers: { host: '127.0.0.1:43120', origin: 'http://127.0.0.1:43120', 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(ok.res.status, 200);
    assert.equal(ok.json.ok, true);
    assert.equal(ok.json.currentVersion, '0.3.0-rc.4');
    assert.equal(ok.json.platform, process.platform);
    assert.equal(ok.json.supported, platformSupport().supported);
    assert.equal(ok.json.pending.status, 'done');
    assert.equal(ok.json.report.entries.length, 0);
    assert.equal(ok.json.state.lastSeenVersion, '0.3.0-rc.4');
    assert.equal(ok.json.snapshotBeforeSwitch, false);
    assert.deepEqual(ok.json.snapshots, []);

    const desktop = await call(stateRoute, {
      method: 'GET',
      headers: { host: '127.0.0.1:43120', origin: 'dsh-app://app', 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(desktop.res.status, 200);

    const wrongMethod = await call(stateRoute, { method: 'POST', headers: { host: '127.0.0.1:43120' } });
    assert.equal(wrongMethod.res.status, 405);

    const crossOrigin = await call(stateRoute, {
      method: 'GET',
      headers: { host: '127.0.0.1:43120', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(crossOrigin.res.status, 403);
    assert.equal(crossOrigin.json.ok, false);

    const foreignHost = await call(stateRoute, { method: 'GET', headers: { host: 'evil.example' } });
    assert.equal(foreignHost.res.status, 403);

    for (const dispose of disposers) dispose();
    assert.equal(routes.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('preflight route lists installed plugins that do not support the target version', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-preflight-'));
  try {
    const resourcesDir = join(dir, 'resources');
    mkdirSync(resourcesDir, { recursive: true });
    writeFileSync(join(resourcesDir, 'app.asar'), buildAsar('0.3.0-rc.4'));
    const profileDir = join(dir, 'profiles', 'desktop');
    const nodeModules = join(profileDir, 'node_modules');
    const writeManifest = (name, manifest) => {
      const target = join(nodeModules, ...name.split('/'), 'package.json');
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, JSON.stringify(manifest));
    };
    const profile = {
      name: 'dsh-profile-desktop',
      dependencies: {
        '@deepseek-ai/dsh-base': '0.3.0-rc.4',
        'dsh-version-control': '0.2.0',
        'old-plugin': '1.0.0',
        'new-plugin': '2.0.0',
        'unknown-plugin': '1.0.0',
      },
    };
    mkdirSync(profileDir, { recursive: true });
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify(profile));
    writeManifest('@deepseek-ai/dsh-base', { name: '@deepseek-ai/dsh-base', version: '0.3.0-rc.4' });
    writeManifest('dsh-version-control', { name: 'dsh-version-control', version: '0.2.0' });
    writeManifest('old-plugin', { name: 'old-plugin', version: '1.0.0', engines: { dsh: '>=0.3.0-rc.1 <0.4.0-0' } });
    writeManifest('new-plugin', { name: 'new-plugin', version: '2.0.0', engines: { dsh: '>=0.4.0-alpha.1' } });
    writeManifest('unknown-plugin', { name: 'unknown-plugin', version: '1.0.0' });

    const { routes, byPath } = setup({
      asarPath: join(resourcesDir, 'app.asar'),
      profileDir,
      dshHome: dir,
      pendingPath: join(dir, 'pending.json'),
      reportPath: join(dir, 'report.json'),
      statePath: join(dir, 'state.json'),
      logsDir: join(dir, 'logs'),
    });
    assert.equal(routes.length, 7);
    const route = byPath('/dsh-version/preflight');
    const headers = { host: '127.0.0.1:43120', origin: 'dsh-app://app', 'content-type': 'application/json' };
    const ok = await call(route, { method: 'POST', headers, body: JSON.stringify({ version: '0.4.0-alpha.2' }) });
    assert.equal(ok.res.status, 200);
    assert.equal(ok.json.ok, true);
    assert.equal(ok.json.direction, 'upgrade');
    assert.equal(ok.json.checked, 3);
    assert.equal(ok.json.compatible, 1);
    assert.equal(ok.json.unknown, 1);
    assert.equal(ok.json.incompatible.length, 1);
    assert.equal(ok.json.incompatible[0].name, 'old-plugin');
    assert.equal(ok.json.incompatible[0].installedVersion, '1.0.0');
    assert.match(ok.json.incompatible[0].detail, />=0\.3\.0-rc\.1 <0\.4\.0-0/);

    const missing = await call(route, { method: 'POST', headers, body: '{}' });
    assert.equal(missing.res.status, 400);
    const same = await call(route, { method: 'POST', headers, body: JSON.stringify({ version: '0.3.0-rc.4' }) });
    assert.equal(same.res.status, 400);
    // The reverse direction highlights the 0.4-only plugin as well.
    const reverse = await call(route, { method: 'POST', headers, body: JSON.stringify({ version: '0.3.0-rc.3' }) });
    assert.equal(reverse.res.status, 200);
    assert.equal(reverse.json.direction, 'downgrade');
    assert.deepEqual(reverse.json.incompatible.map((item) => item.name), ['new-plugin']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unpacked dsh-purge layout is readable, lists versions and blocks version changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-purge-layout-'));
  const originalFetch = globalThis.fetch;
  try {
    const resourcesDir = join(dir, 'resources');
    const unpackedDir = join(resourcesDir, 'app');
    mkdirSync(unpackedDir, { recursive: true });
    writeFileSync(join(unpackedDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.3.0-rc.4' }));
    writeFileSync(join(resourcesDir, 'app.asar.purge-1234.bak'), 'not a real asar; the unpacked package.json is authoritative');
    const profileDir = join(dir, 'profiles', 'desktop');
    mkdirSync(profileDir, { recursive: true });
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'dsh-profile-desktop', dependencies: {} }));
    const paths = {
      resourcesDir,
      asarPath: join(resourcesDir, 'app.asar'),
      profileDir,
      dshHome: dir,
      pendingPath: join(dir, 'pending.json'),
      reportPath: join(dir, 'report.json'),
      statePath: join(dir, 'state.json'),
      logsDir: join(dir, 'logs'),
    };
    const { byPath } = setup(paths);
    const headers = { host: '127.0.0.1:43120', origin: 'dsh-app://app' };

    const state = await call(byPath('/dsh-version/state'), { method: 'GET', headers });
    assert.equal(state.res.status, 200);
    assert.equal(state.json.currentVersion, '0.3.0-rc.4');
    assert.equal(state.json.layout, 'unpacked');
    assert.equal(state.json.purgeApplied, true);
    assert.match(state.json.purgeBackup, /app\.asar\.purge-1234\.bak$/);
    assert.equal(state.json.supported, platformSupport().supported);

    globalThis.fetch = async (url) => {
      if (String(url).includes('api.github.com')) {
        return { ok: true, json: async () => ([{ name: 'dsh-v0.4.0-alpha.2' }, { name: 'dsh-v0.3.0-rc.3' }]) };
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const versions = await call(byPath('/dsh-version/versions'), { method: 'GET', headers });
    assert.equal(versions.res.status, 200);
    assert.equal(versions.json.currentVersion, '0.3.0-rc.4');
    assert.equal(versions.json.layout, 'unpacked');
    assert.equal(versions.json.purgeApplied, true);
    assert.ok(versions.json.upgrades.includes('0.4.0-alpha.2'));
    assert.ok(versions.json.downgrades.includes('0.3.0-rc.3'));

    const blocked = await call(byPath('/dsh-version/apply'), {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ version: '0.4.0-alpha.2' }),
    });
    assert.equal(blocked.res.status, 409);
    assert.equal(blocked.json.ok, false);
    assert.match(blocked.json.error, /dsh-purge/);
    assert.match(blocked.json.error, /重装|改名回 app\.asar/);
    assert.match(blocked.json.error, /purge revert/);
    assert.match(blocked.json.error, /不会恢复 app\.asar/);
  } finally {
    globalThis.fetch = originalFetch;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('snapshot option and restore routes validate input and toggle state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-http-snap-'));
  try {
    const resourcesDir = join(dir, 'resources');
    mkdirSync(resourcesDir, { recursive: true });
    writeFileSync(join(resourcesDir, 'app.asar'), buildAsar('0.3.0-rc.4'));
    const profileDir = join(dir, 'profiles', 'desktop');
    mkdirSync(join(dir, 'storages'), { recursive: true });
    mkdirSync(profileDir, { recursive: true });
    writeFileSync(join(dir, 'storages', 'workspace.json'), '{"unit":{"name":"workspace","version":2},"tables":{"workspaces":{}}}\n');
    writeFileSync(join(profileDir, 'package.json'), '{"name":"dsh-profile-desktop","dependencies":{}}\n');
    const stateDir = join(dir, 'dsh-version-control');
    const { byPath } = setup({
      resourcesDir,
      asarPath: join(resourcesDir, 'app.asar'),
      profileDir,
      dshHome: dir,
      stateDir,
      backupsDir: join(stateDir, 'backups'),
      pendingPath: join(stateDir, 'pending.json'),
      reportPath: join(stateDir, 'report.json'),
      statePath: join(stateDir, 'state.json'),
      logsDir: join(stateDir, 'logs'),
    });
    const headers = { host: '127.0.0.1:43120', origin: 'dsh-app://app', 'content-type': 'application/json' };
    const optionRoute = byPath('/dsh-version/snapshot-option');
    const bad = await call(optionRoute, { method: 'POST', headers, body: '{}' });
    assert.equal(bad.res.status, 400);
    const on = await call(optionRoute, { method: 'POST', headers, body: JSON.stringify({ enabled: true }) });
    assert.equal(on.res.status, 200);
    assert.equal(on.json.snapshotBeforeSwitch, true);
    const state = await call(byPath('/dsh-version/state'), { method: 'GET', headers });
    assert.equal(state.json.snapshotBeforeSwitch, true);

    const restoreRoute = byPath('/dsh-version/snapshot-restore');
    const missing = await call(restoreRoute, { method: 'POST', headers, body: '{}' });
    assert.equal(missing.res.status, 400);
    const invalid = await call(restoreRoute, { method: 'POST', headers, body: JSON.stringify({ id: '../evil' }) });
    assert.equal(invalid.res.status, 409);
    assert.match(invalid.json.error, /无效的快照 ID/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('downgrade route validates the request body before doing any work', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-http-body-'));
  try {
    const { byPath } = setup({
      asarPath: join(dir, 'app.asar'),
      profileDir: join(dir, 'profiles', 'desktop'),
      dshHome: dir,
      pendingPath: join(dir, 'pending.json'),
      reportPath: join(dir, 'report.json'),
      statePath: join(dir, 'state.json'),
      logsDir: join(dir, 'logs'),
    });
    const route = byPath('/dsh-version/apply');
    const missing = await call(route, {
      method: 'POST',
      headers: { host: '127.0.0.1:43120', origin: 'dsh-app://app', 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(missing.res.status, 400);
    assert.match(missing.json.error, /缺少/);

    const wrongMethod = await call(route, { method: 'GET', headers: { host: '127.0.0.1:43120' } });
    assert.equal(wrongMethod.res.status, 405);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('allowPluginRequest accepts loopback same-origin and rejects opaque or mismatched origins', () => {
  const res = mockResponse();
  assert.equal(allowPluginRequest({ headers: { host: 'localhost:3080' } }, res), true);
  assert.equal(allowPluginRequest({ headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' } }, res), true);
  assert.equal(allowPluginRequest({ headers: { host: '127.0.0.1:3080', origin: 'dsh-app://app' } }, res), true);
  assert.equal(allowPluginRequest({ headers: { host: '127.0.0.1:3080', origin: 'null' } }, res), false);
  assert.equal(allowPluginRequest({ headers: { host: '[::1]:3080' } }, res), true);
});
