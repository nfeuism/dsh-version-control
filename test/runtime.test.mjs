import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { readAsarVersion } from '../lib/asar.js';
import { runCompatibilityScan, formatScanReport, runStartupCheck, listOfficialVersions, versionDirection, readInstallInfo, resolvePaths, platformSupport, officialInstallerUrl } from '../lib/runtime.js';
import { migrateWorkspaceForTarget } from '../lib/workspace.js';

function buildAsar(version) {
  const content = Buffer.from(JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version }), 'utf8');
  const json = Buffer.from(JSON.stringify({ files: { 'package.json': { size: content.length, offset: '0' } } }), 'utf8');
  const paddedLength = Math.ceil(json.length / 4) * 4;
  const payloadSize = 4 + paddedLength;
  const headerPickleSize = 4 + payloadSize;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(headerPickleSize, 4);
  head.writeUInt32LE(payloadSize, 8);
  head.writeUInt32LE(json.length, 12);
  const padding = Buffer.alloc(paddedLength - json.length);
  return Buffer.concat([head, json, padding, content]);
}

test('platform support and macOS path resolution cover Windows x64 and macOS Apple Silicon', () => {
  assert.equal(platformSupport('win32', 'x64').supported, true);
  assert.equal(platformSupport('darwin', 'arm64').supported, true);
  assert.equal(platformSupport('darwin', 'arm64').platformKey, 'mac-arm64');
  assert.equal(platformSupport('darwin', 'x64').supported, false);
  assert.match(platformSupport('darwin', 'x64').reason, /Apple Silicon/);
  assert.equal(platformSupport('linux', 'x64').supported, false);
  assert.equal(
    officialInstallerUrl('0.3.0-rc.4', 'darwin'),
    'https://download.deepseek.com/dsh-desk/bin/mac-arm64/develop/deepseek-harness-0.3.0-rc.4-mac-arm64.zip',
  );
  assert.equal(
    officialInstallerUrl('0.3.0-rc.4', 'win32'),
    'https://download.deepseek.com/dsh-desk/bin/win-x64/develop/deepseek-harness-0.3.0-rc.4-win-x64.exe',
  );

  const bundle = join(tmpdir(), `fake-${process.pid}`, 'DeepSeek Harness.app');
  const exePath = join(bundle, 'Contents', 'MacOS', 'DeepSeek Harness');
  const dshHome = join(tmpdir(), `fake-home-${process.pid}`, '.dsh');
  const profileDir = join(dshHome, 'profiles', 'desktop');
  const paths = resolvePaths({ platform: 'darwin', arch: 'arm64', exePath, dshHome, profileDir });
  assert.equal(paths.appBundlePath, bundle);
  assert.equal(paths.resourcesDir, join(bundle, 'Contents', 'Resources'));
  assert.equal(paths.asarPath, join(bundle, 'Contents', 'Resources', 'app.asar'));
  assert.equal(paths.installDir, dirname(bundle));
  assert.equal(paths.nodeExe, join(bundle, 'Contents', 'Resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node'));
  assert.equal(paths.pnpmMjs, join(bundle, 'Contents', 'Resources', 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs'));
});

test('readInstallInfo prefers app.asar and falls back to the dsh-purge unpacked app directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-install-info-'));
  try {
    const resourcesDir = join(dir, 'resources');
    mkdirSync(join(resourcesDir, 'app'), { recursive: true });
    const paths = { resourcesDir, asarPath: join(resourcesDir, 'app.asar') };
    writeFileSync(paths.asarPath, buildAsar('0.4.0-alpha.2'));
    const asarInfo = readInstallInfo(paths);
    assert.deepEqual(
      { version: asarInfo.version, layout: asarInfo.layout, purgeApplied: asarInfo.purgeApplied },
      { version: '0.4.0-alpha.2', layout: 'asar', purgeApplied: false },
    );

    rmSync(paths.asarPath);
    writeFileSync(join(resourcesDir, 'app', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.3.0-rc.4' }));
    writeFileSync(join(resourcesDir, 'app.asar.purge-abc.bak'), 'backup');
    const unpackedInfo = readInstallInfo(paths);
    assert.equal(unpackedInfo.version, '0.3.0-rc.4');
    assert.equal(unpackedInfo.layout, 'unpacked');
    assert.equal(unpackedInfo.purgeApplied, true);
    assert.equal(unpackedInfo.purgeBackup, join(resourcesDir, 'app.asar.purge-abc.bak'));

    rmSync(join(resourcesDir, 'app'), { recursive: true, force: true });
    rmSync(join(resourcesDir, 'app.asar.purge-abc.bak'));
    assert.throws(() => readInstallInfo(paths), /未找到 DSH 桌面安装或版本信息/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readAsarVersion parses the embedded package.json version', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-asar-'));
  try {
    const file = join(dir, 'app.asar');
    writeFileSync(file, buildAsar('0.3.0-rc.4'));
    assert.equal(readAsarVersion(file), '0.3.0-rc.4');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeJson(file, value) {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

test('compatibility scan keeps compatible/unknown plugins and switches incompatible ones', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-profile-'));
  try {
    const profileDir = join(dir, 'profiles', 'desktop');
    const nodeModules = join(profileDir, 'node_modules');
    writeJson(join(profileDir, 'package.json'), {
      name: 'dsh-profile-desktop',
      dependencies: {
        '@deepseek-ai/dsh-base': '0.3.0-rc.4',
        'dsh-downgrade': '0.1.0',
        'good-plugin': '1.0.0',
        'unknown-plugin': '1.0.0',
        '@acme/bad-plugin': '2.0.0',
        '@acme/no-fix': '1.0.0',
      },
    });
    writeJson(join(nodeModules, '@deepseek-ai', 'dsh-base', 'package.json'), { name: '@deepseek-ai/dsh-base', version: '0.3.0-rc.4' });
    writeJson(join(nodeModules, 'good-plugin', 'package.json'), { name: 'good-plugin', version: '1.0.0', engines: { dsh: '>=0.3.0-rc.1 <0.4.0' } });
    writeJson(join(nodeModules, 'unknown-plugin', 'package.json'), { name: 'unknown-plugin', version: '1.0.0' });
    writeJson(join(nodeModules, '@acme', 'bad-plugin', 'package.json'), { name: '@acme/bad-plugin', version: '2.0.0', engines: { dsh: '>=0.4.0-alpha.1' } });
    writeJson(join(nodeModules, '@acme', 'no-fix', 'package.json'), { name: '@acme/no-fix', version: '1.0.0', engines: { dsh: '>=0.5.0' } });

    const installs = [];
    const registry = async (name) => {
      if (name === '@acme/bad-plugin') {
        return {
          versions: {
            '2.0.0': { engines: { dsh: '>=0.4.0-alpha.1' } },
            '1.5.0': { engines: { dsh: '>=0.3.0-rc.1 <0.4.0' } },
            '1.2.0': { engines: { dsh: '>=0.3.0-rc.1 <0.4.0' } },
          },
        };
      }
      if (name === '@acme/no-fix') {
        return { versions: { '1.0.0': { engines: { dsh: '>=0.5.0' } }, '1.1.0': { engines: { dsh: '>=0.5.0' } } } };
      }
      throw new Error(`unexpected registry lookup for ${name}`);
    };
    const installPackage = async (name, version) => {
      installs.push([name, version]);
      writeJson(join(nodeModules, ...name.split('/'), 'package.json'), { name, version, engines: { dsh: '>=0.3.0-rc.1 <0.4.0' } });
      return { ok: true };
    };

    const report = await runCompatibilityScan({
      paths: { profileDir },
      targetVersion: '0.3.0-rc.4',
      installPackage,
      fetchRegistry: registry,
    });

    assert.deepEqual(installs, [['@acme/bad-plugin', '1.5.0']]);
    assert.equal(report.changed, true);
    assert.equal(report.restartRequired, true);
    assert.deepEqual(report.unresolved, ['@acme/no-fix']);
    const byName = Object.fromEntries(report.entries.map((entry) => [entry.name, entry]));
    assert.equal(byName['good-plugin'].action, 'kept');
    assert.equal(byName['unknown-plugin'].action, 'kept');
    assert.equal(byName['@acme/bad-plugin'].action, 'installed');
    assert.equal(byName['@acme/bad-plugin'].previousVersion, '2.0.0');
    assert.equal(byName['@acme/bad-plugin'].installedVersion, '1.5.0');
    assert.equal(byName['@acme/bad-plugin'].afterStatus, 'compatible');
    assert.equal(byName['@acme/no-fix'].action, 'not-found');
    assert.equal(byName['@deepseek-ai/dsh-base'], undefined);
    assert.equal(byName['dsh-downgrade'], undefined);

    const text = formatScanReport(report);
    assert.match(text, /@acme\/bad-plugin@2\.0\.0 不兼容/);
    assert.match(text, /已回退到 @acme\/bad-plugin@1\.5\.0/);
    assert.match(text, /未解决 1 个/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('official version listing separates upgrades from downgrades around the current version', async () => {
  const tagsFetch = async () => ({
    ok: true,
    json: async () => ([
      { name: 'dsh-v0.3.0-rc.4' },
      { name: 'dsh-v0.3.0-rc.5' },
      { name: 'dsh-v0.4.0-alpha.1' },
      { name: 'dsh-v0.4.0-alpha.2' },
      { name: 'dsh-v0.3.0-rc.3' },
      { name: 'not-a-version' },
      { name: 'dsh-v0.2.2-rc.4' },
    ]),
  });
  const lists = await listOfficialVersions('0.3.0-rc.4', tagsFetch);
  assert.deepEqual(lists.upgrades, ['0.4.0-alpha.2', '0.4.0-alpha.1', '0.3.0-rc.5']);
  assert.equal(lists.downgrades[0], '0.3.0-rc.3');
  assert.equal(lists.downgrades.includes('0.3.0-rc.4'), false);
  assert.equal(lists.upgrades.includes('0.3.0-rc.4'), false);
  assert.equal(versionDirection('0.4.0-alpha.2', '0.3.0-rc.4'), 'upgrade');
  assert.equal(versionDirection('0.3.0-rc.3', '0.3.0-rc.4'), 'downgrade');
  // A failing tags request still yields the bundled fallback groups.
  const fallback = await listOfficialVersions('0.3.0-rc.4', async () => { throw new Error('offline'); });
  assert.ok(fallback.upgrades.includes('0.4.0-alpha.2'));
  assert.ok(fallback.downgrades.includes('0.3.0-rc.3'));
});

test('workspace migration keeps every session id for the target reader', () => {
  const v3 = {
    unit: { name: 'workspace', version: 3 },
    global: { initialized: true, defaultWorkspaceId: 'w', workspaceIds: ['w'], archivedSessionIds: [], pinnedSessionIds: ['p'] },
    tables: {
      workspaces: { w: { title: 't', defaultEnvironmentId: 'e', sessionIds: ['s1', 's2', 's3'], createdAt: 'a', updatedAt: 'b' } },
      environments: { e: { resources: [{ kind: 'dir', path: 'C:\\work' }], createdAt: 'a', updatedAt: 'a' } },
    },
  };
  const { doc } = migrateWorkspaceForTarget(v3, '0.3.0-rc.4');
  assert.deepEqual(doc.tables.workspaces.w.sessionIds, ['s1', 's2', 's3']);
  assert.equal(doc.tables.workspaces.w.path, 'C:\\work');
  assert.deepEqual(doc.global.pinnedSessionIds, ['p']);
});

test('startup check runs the scan after a downgrade helper task and marks pending done', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-startup-'));
  try {
    const resourcesDir = join(dir, 'resources');
    mkdirSync(resourcesDir, { recursive: true });
    writeFileSync(join(resourcesDir, 'app.asar'), buildAsar('0.3.0-rc.4'));
    const profileDir = join(dir, 'profiles', 'desktop');
    const nodeModules = join(profileDir, 'node_modules');
    writeJson(join(profileDir, 'package.json'), {
      name: 'dsh-profile-desktop',
      dependencies: { 'old-plugin': '2.0.0' },
    });
    writeJson(join(nodeModules, 'old-plugin', 'package.json'), {
      name: 'old-plugin',
      version: '2.0.0',
      engines: { dsh: '>=0.4.0-alpha.1' },
    });
    const paths = {
      asarPath: join(resourcesDir, 'app.asar'),
      profileDir,
      pendingPath: join(dir, 'dsh-downgrade', 'pending.json'),
      reportPath: join(dir, 'dsh-downgrade', 'last-report.json'),
      statePath: join(dir, 'dsh-downgrade', 'state.json'),
      logsDir: join(dir, 'dsh-downgrade', 'logs'),
    };
    writeJson(paths.pendingPath, {
      status: 'installed',
      fromVersion: '0.4.0-alpha.2',
      targetVersion: '0.3.0-rc.4',
      createdAt: '2026-12-26T12:00:00.000Z',
    });
    const installs = [];
    const report = await runStartupCheck({}, {
      paths,
      fetchRegistry: async () => ({
        versions: {
          '2.0.0': { engines: { dsh: '>=0.4.0-alpha.1' } },
          '1.0.0': { engines: { dsh: '>=0.3.0-rc.1 <0.4.0' } },
        },
      }),
      installPackage: async (name, version) => {
        installs.push([name, version]);
        writeJson(join(nodeModules, 'old-plugin', 'package.json'), { name, version, engines: { dsh: '>=0.3.0-rc.1 <0.4.0' } });
        return { ok: true };
      },
    });
    assert.deepEqual(installs, [['old-plugin', '1.0.0']]);
    assert.equal(report.detection, 'downgrade-helper');
    assert.equal(report.changed, true);
    const pending = JSON.parse(readFileSync(paths.pendingPath, 'utf8'));
    assert.equal(pending.status, 'done');
    assert.equal(pending.scanCompletedAt, report.scannedAt);
    const saved = JSON.parse(readFileSync(paths.reportPath, 'utf8'));
    assert.equal(saved.entries[0].action, 'installed');
    const state = JSON.parse(readFileSync(paths.statePath, 'utf8'));
    assert.equal(state.lastSeenVersion, '0.3.0-rc.4');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startup check detects a manual version drop and does not rescan an unchanged boot', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-drop-'));
  try {
    const resourcesDir = join(dir, 'resources');
    mkdirSync(resourcesDir, { recursive: true });
    writeFileSync(join(resourcesDir, 'app.asar'), buildAsar('0.3.0-rc.4'));
    const profileDir = join(dir, 'profiles', 'desktop');
    writeJson(join(profileDir, 'package.json'), { name: 'dsh-profile-desktop', dependencies: {} });
    const paths = {
      asarPath: join(resourcesDir, 'app.asar'),
      profileDir,
      pendingPath: join(dir, 'dsh-downgrade', 'pending.json'),
      reportPath: join(dir, 'dsh-downgrade', 'last-report.json'),
      statePath: join(dir, 'dsh-downgrade', 'state.json'),
      logsDir: join(dir, 'dsh-downgrade', 'logs'),
    };
    writeJson(paths.statePath, { lastSeenVersion: '0.4.0-alpha.2' });
    const first = await runStartupCheck({}, { paths, fetchRegistry: async () => ({ versions: {} }), installPackage: async () => ({ ok: true }) });
    assert.equal(first.detection, 'version-drop');
    const second = await runStartupCheck({}, { paths, fetchRegistry: async () => ({ versions: {} }), installPackage: async () => ({ ok: true }) });
    assert.equal(second, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
