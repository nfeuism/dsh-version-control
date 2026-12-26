import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const PROFILE_FILES = ['package.json', 'pnpm-lock.yaml', 'cordis.patch.yml', 'pnpm-workspace.yaml'];
const SNAPSHOT_ID = /^[0-9A-Za-z][0-9A-Za-z._-]*$/;

function stateDirOf(paths) {
  return paths.stateDir ?? join(paths.dshHome, 'dsh-version-control');
}

export function snapshotsDir(paths) {
  return join(stateDirOf(paths), 'snapshots');
}

function optionsPath(paths) {
  return join(stateDirOf(paths), 'snapshot-options.json');
}

export function readSnapshotOptions(paths) {
  try {
    const doc = JSON.parse(readFileSync(optionsPath(paths), 'utf8'));
    return { snapshotBeforeSwitch: doc?.snapshotBeforeSwitch === true };
  } catch {
    return { snapshotBeforeSwitch: false };
  }
}

export function writeSnapshotOptions(paths, patch) {
  const next = { ...readSnapshotOptions(paths), ...patch };
  mkdirSync(stateDirOf(paths), { recursive: true });
  const tmp = `${optionsPath(paths)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ schemaVersion: 1, snapshotBeforeSwitch: next.snapshotBeforeSwitch === true }, null, 2)}\n`, 'utf8');
  renameSync(tmp, optionsPath(paths));
  return next;
}

export function listSnapshots(paths) {
  const root = snapshotsDir(paths);
  if (!existsSync(root)) return [];
  const items = [];
  for (const name of readdirSync(root)) {
    if (!SNAPSHOT_ID.test(name)) continue;
    const metaPath = join(root, name, 'snapshot.json');
    if (!existsSync(metaPath)) continue;
    try {
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
      items.push({
        id: String(meta.id ?? name),
        createdAt: String(meta.createdAt ?? ''),
        kind: String(meta.kind ?? 'switch'),
        fromVersion: meta.fromVersion ?? null,
        targetVersion: meta.targetVersion ?? null,
        direction: meta.direction ?? null,
        includes: Array.isArray(meta.includes) ? meta.includes : [],
      });
    } catch {
      /* ignore unreadable snapshot entries */
    }
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Copy storages and profile config files into a named rollback snapshot (opt-in). */
export function createSnapshot(paths, { fromVersion, targetVersion, direction = null, kind = 'switch' }) {
  const root = snapshotsDir(paths);
  mkdirSync(root, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-').replace('Z', '');
  const id = `${stamp}-${randomBytes(2).toString('hex')}`;
  const snapshotDir = join(root, id);
  try {
    mkdirSync(snapshotDir, { recursive: true });
    const storages = join(paths.dshHome, 'storages');
    const includes = [];
    if (existsSync(storages)) {
      cpSync(storages, join(snapshotDir, 'storages'), { recursive: true });
      includes.push('storages');
    }
    const profileDir = join(snapshotDir, 'profile');
    mkdirSync(profileDir, { recursive: true });
    for (const name of PROFILE_FILES) {
      const source = join(paths.profileDir, name);
      if (existsSync(source)) {
        copyFileSync(source, join(profileDir, name));
        includes.push(`profile/${name}`);
      }
    }
    const meta = {
      schemaVersion: 1,
      id,
      kind,
      createdAt: new Date().toISOString(),
      fromVersion: fromVersion ?? null,
      targetVersion: targetVersion ?? null,
      direction: direction ?? null,
      includes,
      note: 'File-copy snapshot of ~/.dsh/storages and profile config files; session logs, plugins and the DSH app bundle are not included.',
    };
    writeFileSync(join(snapshotDir, 'snapshot.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    return meta;
  } catch (error) {
    rmSync(snapshotDir, { recursive: true, force: true });
    throw error;
  }
}

function backupCurrentState(paths, id) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupsRoot = paths.backupsDir ?? join(stateDirOf(paths), 'backups');
  const dir = join(backupsRoot, `before-restore-${stamp}-${id}`);
  mkdirSync(dir, { recursive: true });
  const storages = join(paths.dshHome, 'storages');
  if (existsSync(storages)) cpSync(storages, join(dir, 'storages'), { recursive: true });
  for (const name of PROFILE_FILES) {
    const source = join(paths.profileDir, name);
    if (existsSync(source)) copyFileSync(source, join(dir, `profile-${name}`));
  }
  return dir;
}

/** Restore a snapshot's storages and profile config files; current state is backed up first. */
export function restoreSnapshot(paths, id) {
  const snapshotId = String(id ?? '');
  if (!SNAPSHOT_ID.test(snapshotId)) throw new Error('无效的快照 ID');
  const snapshotDir = join(snapshotsDir(paths), snapshotId);
  const metaPath = join(snapshotDir, 'snapshot.json');
  if (!existsSync(metaPath)) throw new Error(`快照不存在：${snapshotId}`);
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const snapshotStorages = join(snapshotDir, 'storages');
  if (!existsSync(snapshotStorages)) throw new Error(`快照 ${snapshotId} 不包含 storages 数据`);
  if (!existsSync(paths.profileDir)) throw new Error(`未找到 profile 目录：${paths.profileDir}`);

  const safetyBackupDir = backupCurrentState(paths, snapshotId);
  const currentStorages = join(paths.dshHome, 'storages');
  rmSync(currentStorages, { recursive: true, force: true });
  cpSync(snapshotStorages, currentStorages, { recursive: true });

  const snapshotProfile = join(snapshotDir, 'profile');
  let restoredProfileFiles = 0;
  for (const name of PROFILE_FILES) {
    const source = join(snapshotProfile, name);
    if (existsSync(source)) {
      copyFileSync(source, join(paths.profileDir, name));
      restoredProfileFiles += 1;
    }
  }
  return {
    id: snapshotId,
    restoredAt: new Date().toISOString(),
    fromVersion: meta.fromVersion ?? null,
    targetVersion: meta.targetVersion ?? null,
    safetyBackupDir,
    restoredProfileFiles,
    note: '已恢复 storages 与 profile 配置文件；会话日志、插件与 DSH 应用本体未改动。请完整退出并重新打开 DSH 使数据生效。',
  };
}
