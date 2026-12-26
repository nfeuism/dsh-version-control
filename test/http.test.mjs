import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { installHttpApi, allowPluginRequest } from '../lib/http.js';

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
      '/dsh-downgrade/downgrade',
      '/dsh-downgrade/scan',
      '/dsh-downgrade/state',
      '/dsh-downgrade/versions',
    ]);
    const stateRoute = byPath('/dsh-downgrade/state');
    const ok = await call(stateRoute, {
      method: 'GET',
      headers: { host: '127.0.0.1:43120', origin: 'http://127.0.0.1:43120', 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(ok.res.status, 200);
    assert.equal(ok.json.ok, true);
    assert.equal(ok.json.currentVersion, '0.3.0-rc.4');
    assert.equal(ok.json.platform, process.platform);
    assert.equal(ok.json.supported, process.platform === 'win32');
    assert.equal(ok.json.pending.status, 'done');
    assert.deepEqual(ok.json.report.entries, []);
    assert.equal(ok.json.state.lastSeenVersion, '0.3.0-rc.4');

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
    const route = byPath('/dsh-downgrade/downgrade');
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
