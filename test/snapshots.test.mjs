import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSnapshot, listSnapshots, readSnapshotOptions, restoreSnapshot, writeSnapshotOptions } from '../lib/snapshots.js';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-downgrade-snapshots-'));
  const dshHome = join(root, '.dsh');
  const stateDir = join(dshHome, 'dsh-version-control');
  const profileDir = join(dshHome, 'profiles', 'desktop');
  mkdirSync(join(dshHome, 'storages', 'session_projcache', 'sessions'), { recursive: true });
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(dshHome, 'storages', 'workspace.json'), '{"unit":{"name":"workspace","version":2},"tables":{"workspaces":{}}}\n');
  writeFileSync(join(dshHome, 'storages', 'session_projcache', 'sessions', 'session-a.json'), '{"version":7}');
  writeFileSync(join(profileDir, 'package.json'), '{"name":"dsh-profile-desktop","dependencies":{}}\n');
  writeFileSync(join(profileDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n');
  const paths = {
    dshHome,
    profileDir,
    stateDir,
    backupsDir: join(stateDir, 'backups'),
    logsDir: join(stateDir, 'logs'),
  };
  return { root, paths };
}

test('snapshot option defaults off and persists when toggled', () => {
  const { root, paths } = setup();
  try {
    assert.deepEqual(readSnapshotOptions(paths), { snapshotBeforeSwitch: false });
    assert.deepEqual(writeSnapshotOptions(paths, { snapshotBeforeSwitch: true }), { snapshotBeforeSwitch: true });
    assert.deepEqual(readSnapshotOptions(paths), { snapshotBeforeSwitch: true });
    writeSnapshotOptions(paths, { snapshotBeforeSwitch: false });
    assert.deepEqual(readSnapshotOptions(paths), { snapshotBeforeSwitch: false });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createSnapshot keeps storages and profile config; restoreSnapshot rolls them back after a safety backup', () => {
  const { root, paths } = setup();
  try {
    const meta = createSnapshot(paths, { fromVersion: '0.3.0-rc.4', targetVersion: '0.4.0-alpha.2', direction: 'upgrade' });
    assert.match(meta.id, /^[0-9TZ-]+[0-9a-f]{4}$/);
    assert.equal(meta.fromVersion, '0.3.0-rc.4');
    assert.equal(meta.targetVersion, '0.4.0-alpha.2');
    assert.equal(meta.direction, 'upgrade');
    assert.ok(meta.includes.includes('storages'));
    assert.ok(meta.includes.includes('profile/package.json'));
    assert.equal(meta.includes.includes('profile/pnpm-workspace.yaml'), false);
    const snapshotDir = join(paths.stateDir, 'snapshots', meta.id);
    assert.equal(readFileSync(join(snapshotDir, 'storages', 'session_projcache', 'sessions', 'session-a.json'), 'utf8'), '{"version":7}');
    assert.equal(readFileSync(join(snapshotDir, 'profile', 'package.json'), 'utf8'), '{"name":"dsh-profile-desktop","dependencies":{}}\n');

    const listed = listSnapshots(paths);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, meta.id);
    assert.equal(listed[0].fromVersion, '0.3.0-rc.4');

    // Mutate current state as a later version switch would.
    writeFileSync(join(paths.dshHome, 'storages', 'workspace.json'), '{"unit":{"name":"workspace","version":3}}\n');
    writeFileSync(join(paths.dshHome, 'storages', 'extra-new-file.json'), '{"new":true}');
    writeFileSync(join(paths.profileDir, 'package.json'), '{"name":"dsh-profile-desktop","dependencies":{"new-plugin":"1.0.0"}}\n');
    rmSync(join(paths.profileDir, 'pnpm-lock.yaml'));

    const restored = restoreSnapshot(paths, meta.id);
    assert.equal(restored.id, meta.id);
    assert.equal(restored.fromVersion, '0.3.0-rc.4');
    assert.equal(restored.restoredProfileFiles, 3);
    assert.equal(existsSync(restored.safetyBackupDir), true);
    assert.match(restored.note, /重新打开 DSH/);

    assert.equal(readFileSync(join(paths.dshHome, 'storages', 'workspace.json'), 'utf8'), '{"unit":{"name":"workspace","version":2},"tables":{"workspaces":{}}}\n');
    assert.equal(existsSync(join(paths.dshHome, 'storages', 'extra-new-file.json')), false);
    assert.equal(readFileSync(join(paths.dshHome, 'storages', 'session_projcache', 'sessions', 'session-a.json'), 'utf8'), '{"version":7}');
    assert.equal(readFileSync(join(paths.profileDir, 'package.json'), 'utf8'), '{"name":"dsh-profile-desktop","dependencies":{}}\n');
    assert.equal(readFileSync(join(paths.profileDir, 'pnpm-lock.yaml'), 'utf8'), 'lockfileVersion: 9\n');

    // The safety backup holds the state that existed right before restoring.
    assert.equal(readFileSync(join(restored.safetyBackupDir, 'storages', 'workspace.json'), 'utf8'), '{"unit":{"name":"workspace","version":3}}\n');
    assert.equal(existsSync(join(restored.safetyBackupDir, 'storages', 'extra-new-file.json')), true);
    assert.equal(readFileSync(join(restored.safetyBackupDir, 'profile-package.json'), 'utf8'), '{"name":"dsh-profile-desktop","dependencies":{"new-plugin":"1.0.0"}}\n');

    assert.equal(listSnapshots(paths)[0].id, meta.id);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('restoreSnapshot rejects invalid or missing snapshot ids', () => {
  const { root, paths } = setup();
  try {
    assert.equal(listSnapshots(paths).length, 0);
    assert.throws(() => restoreSnapshot(paths, '../etc/passwd'), /无效的快照 ID/);
    assert.throws(() => restoreSnapshot(paths, 'does-not-exist'), /快照不存在/);
    assert.throws(() => restoreSnapshot(paths, ''), /无效的快照 ID/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
