import {
  copyFileSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { readAsarVersion } from './asar.js';
import { migrateWorkspaceForTarget } from './workspace.js';
import { evaluateCompatibility, selectCompatibleVersion } from './compat.js';
import { migrateSessionLogsForTarget, restoreDowngradeBackup } from './session-compat.js';
import { createSnapshot, readSnapshotOptions } from './snapshots.js';

const FEED_BASE = 'https://download.deepseek.com/dsh-desk/bin/win-x64/develop';
const TAGS_URL = 'https://api.github.com/repos/deepseek-ai/deepseek-harness/tags?per_page=100';
const FALLBACK_VERSIONS = [
  '0.4.0-alpha.2', '0.4.0-alpha.1',
  '0.3.0-rc.5', '0.3.0-rc.4', '0.3.0-rc.3', '0.3.0-rc.2', '0.3.0-rc.1',
  '0.2.2-rc.3', '0.2.1-rc.5', '0.2.1-rc.3',
];

export const HELP_TEXT = [
  'DSH 版本控制：升级 / 回退桌面版并自动适配插件（Windows x64）',
  '  /downgrade list            列出可升级的较新版本与可回退的旧版本',
  '  /downgrade scan            按当前版本扫描已装插件，并把不兼容插件切换到兼容版本（可能升级或回退）',
  '  /downgrade preflight <版本>  检查已安装插件是否支持目标版本（不兼容会提示可能停用）',
  '  /downgrade status          查看版本任务、上次插件适配报告与备份信息',
  '  /downgrade <版本>          切换版本（更高=升级，更低=回退），例如 /downgrade 0.4.0-alpha.2',
  '  /downgrade help            显示本帮助',
].join('\n');

/** Move the previous dsh-downgrade state directory on first run of the renamed plugin. */
export function migrateLegacyState(paths) {
  if (existsSync(paths.stateDir) || !existsSync(paths.legacyStateDir)) return false;
  try {
    renameSync(paths.legacyStateDir, paths.stateDir);
    return true;
  } catch {
    return false;
  }
}

export function findProfileDir(dshHome) {
  const isProfileDir = (candidate) => {
    try {
      const full = resolve(candidate);
      return basename(dirname(full)) === 'profiles' && existsSync(join(full, 'package.json'));
    } catch {
      return false;
    }
  };
  for (const arg of process.argv) {
    if (typeof arg === 'string' && isProfileDir(arg)) return resolve(arg);
  }
  const cwd = process.cwd();
  if (isProfileDir(cwd)) return cwd;
  const flag = process.argv.indexOf('--profile');
  if (flag !== -1 && typeof process.argv[flag + 1] === 'string') {
    const candidate = join(dshHome, 'profiles', process.argv[flag + 1]);
    if (isProfileDir(candidate)) return candidate;
  }
  return cwd;
}

export function platformSupport(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return { supported: true, platformKey: 'win-x64', label: 'Windows x64' };
  if (platform === 'darwin' && arch === 'arm64') return { supported: true, platformKey: 'mac-arm64', label: 'macOS Apple Silicon' };
  if (platform === 'darwin') {
    return { supported: false, platformKey: 'mac-x64', label: 'macOS Intel', reason: '官方当前仅提供 macOS Apple Silicon（arm64）安装包，暂不支持 Intel Mac' };
  }
  return { supported: false, platformKey: platform, label: platform, reason: '仅支持 Windows x64 与 macOS Apple Silicon（arm64）桌面版' };
}

export function resolvePaths(overrides = {}) {
  const platform = overrides.platform ?? process.platform;
  const arch = overrides.arch ?? process.arch;
  const exePath = overrides.exePath ?? process.execPath;
  let appBundlePath = overrides.appBundlePath ?? null;
  let installDir;
  let resourcesDir;
  if (platform === 'darwin') {
    const contentsDir = resolve(dirname(exePath), '..');
    appBundlePath = appBundlePath ?? resolve(contentsDir, '..');
    resourcesDir = overrides.resourcesDir ?? join(contentsDir, 'Resources');
    installDir = overrides.installDir ?? dirname(appBundlePath);
  } else {
    installDir = overrides.installDir ?? dirname(exePath);
    resourcesDir = overrides.resourcesDir ?? join(installDir, 'resources');
    appBundlePath = overrides.appBundlePath ?? join(installDir, 'DeepSeek Harness.exe');
  }
  const asarPath = overrides.asarPath ?? join(resourcesDir, 'app.asar');
  const envHome = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== '' ? process.env.DSH_HOME.trim() : null;
  const dshHome = overrides.dshHome ?? envHome ?? join(homedir(), '.dsh');
  const profileDir = overrides.profileDir ?? findProfileDir(dshHome);
  const stateDir = join(dshHome, 'dsh-version-control');
  const depsDir = join(resourcesDir, 'runtime', 'primary-runtime', 'dependencies');
  return {
    platform,
    arch,
    exePath,
    installDir,
    appBundlePath,
    resourcesDir,
    asarPath,
    profileDir,
    dshHome,
    stateDir,
    legacyStateDir: join(dshHome, 'dsh-downgrade'),
    cacheDir: join(stateDir, 'cache'),
    backupsDir: join(stateDir, 'backups'),
    logsDir: join(stateDir, 'logs'),
    pendingPath: join(stateDir, 'pending.json'),
    reportPath: join(stateDir, 'last-report.json'),
    statePath: join(stateDir, 'state.json'),
    nodeExe: overrides.nodeExe ?? join(depsDir, 'node', 'bin', platform === 'win32' ? 'node.exe' : 'node'),
    pnpmMjs: join(depsDir, 'pnpm', 'bin', 'pnpm.mjs'),
  };
}

export function readJsonFile(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}

const PURGE_ASAR_BACKUP = /^app\.asar\.purge-.*\.bak$/u;

function newestPurgeBackup(resourcesDir) {
  try {
    const backups = readdirSync(resourcesDir).filter((name) => PURGE_ASAR_BACKUP.test(name)).sort();
    return backups.length > 0 ? join(resourcesDir, backups[backups.length - 1]) : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the installed desktop version and layout. dsh-purge moves
 * resources/app.asar aside and runs the unpacked resources/app directory, so
 * the version then lives in resources/app/package.json rather than the asar.
 */
export function readInstallInfo(paths) {
  const resourcesDir = paths.resourcesDir ?? dirname(paths.asarPath);
  const unpackedPackagePath = join(resourcesDir, 'app', 'package.json');
  if (existsSync(paths.asarPath)) {
    return {
      version: readAsarVersion(paths.asarPath),
      layout: 'asar',
      purgeApplied: false,
      purgeBackup: null,
      unpackedPresent: existsSync(unpackedPackagePath),
    };
  }
  const unpacked = readJsonFile(unpackedPackagePath);
  if (typeof unpacked?.version === 'string' && unpacked.version !== '') {
    return {
      version: unpacked.version,
      layout: 'unpacked',
      purgeApplied: true,
      purgeBackup: newestPurgeBackup(resourcesDir),
      unpackedPresent: true,
    };
  }
  const backup = newestPurgeBackup(resourcesDir);
  if (backup !== null) {
    try {
      return {
        version: readAsarVersion(backup),
        layout: 'backup',
        purgeApplied: true,
        purgeBackup: backup,
        unpackedPresent: false,
      };
    } catch {
      /* fall through to the missing-installation error */
    }
  }
  throw new Error(`未找到 DSH 桌面安装或版本信息（${paths.asarPath} / ${unpackedPackagePath}）`);
}

export function readInstalledVersion(paths) {
  return readInstallInfo(paths).version;
}

export function officialInstallerUrl(version, platform = process.platform) {
  if (platform === 'darwin') {
    return `${FEED_BASE.replace('/win-x64/', '/mac-arm64/')}/deepseek-harness-${version}-mac-arm64.zip`;
  }
  return `${FEED_BASE}/deepseek-harness-${version}-win-x64.exe`;
}

export async function listOfficialVersions(currentVersion, fetchImpl = fetch) {
  const found = new Set(FALLBACK_VERSIONS);
  try {
    const res = await fetchImpl(TAGS_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-version-control' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const tags = await res.json();
      if (Array.isArray(tags)) {
        for (const tag of tags) {
          const match = /^dsh-v(.+)$/.exec(String(tag?.name ?? ''));
          if (match && semver.valid(match[1]) !== null) found.add(match[1]);
        }
      }
    }
  } catch {
    /* offline: fall back to the bundled tag list */
  }
  if (semver.valid(currentVersion) === null) return { upgrades: [], downgrades: [] };
  const others = [...found].filter((version) => semver.valid(version) !== null && version !== currentVersion);
  return {
    upgrades: others.filter((version) => semver.gt(version, currentVersion)).sort(semver.rcompare),
    downgrades: others.filter((version) => semver.lt(version, currentVersion)).sort(semver.rcompare),
  };
}

export async function listPreviousVersions(currentVersion, fetchImpl = fetch) {
  return (await listOfficialVersions(currentVersion, fetchImpl)).downgrades;
}

export function versionDirection(targetVersion, fromVersion) {
  return semver.gt(targetVersion, fromVersion) ? 'upgrade' : 'downgrade';
}

export async function downloadFile(url, dest, log = () => {}, fetchImpl = fetch) {
  mkdirSync(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  rmSync(part, { force: true });
  let res;
  try {
    res = await fetchImpl(url, { redirect: 'follow', headers: { 'user-agent': 'dsh-downgrade' } });
  } catch (error) {
    throw new Error(`下载失败：${error?.message ?? error}`);
  }
  if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status} ${url}`);
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    renameSync(part, dest);
  } catch (error) {
    rmSync(part, { force: true });
    throw new Error(`下载中断：${error?.message ?? error}`);
  }
  log(`下载完成：${dest}（${statSync(dest).size} 字节）`);
  return dest;
}

/** Authenticode signature + embedded version check for an official installer. */
export function verifyOfficialInstaller(file, expectedVersion) {
  if (!existsSync(file)) throw new Error(`安装包不存在：${file}`);
  const script = [
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    '$p=$env:DSH_DG_FILE',
    '$s=Get-AuthenticodeSignature -LiteralPath $p',
    '$v=(Get-Item -LiteralPath $p).VersionInfo',
    "[pscustomobject]@{status=[string]$s.Status; subject=if($s.SignerCertificate){$s.SignerCertificate.Subject}else{''}; productVersion=[string]$v.ProductVersion} | ConvertTo-Json -Compress",
  ].join('; ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, DSH_DG_FILE: file },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  if (result.status !== 0) {
    throw new Error(`无法校验安装包：${String(result.stderr || result.stdout || result.error?.message || '').trim().slice(-400)}`);
  }
  const line = String(result.stdout).split(/\r?\n/).map((item) => item.trim()).filter((item) => item.startsWith('{')).pop();
  let info;
  try {
    info = JSON.parse(line ?? '');
  } catch {
    throw new Error('无法解析安装包校验结果');
  }
  if (info.status !== 'Valid') throw new Error(`安装包 Authenticode 签名无效：${info.status}`);
  if (!String(info.subject).includes('DeepSeek')) throw new Error(`安装包签名者不是 DeepSeek：${info.subject}`);
  if (info.productVersion !== expectedVersion) {
    throw new Error(`安装包版本不匹配：期望 ${expectedVersion}，实际 ${info.productVersion}`);
  }
  return info;
}

function runTool(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 5 * 60 * 1000, ...options });
  if (result.error) throw new Error(`${command} 执行失败：${result.error.message}`);
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim().slice(-600);
    throw new Error(`${command} 退出码 ${String(result.status)}${detail ? `：${detail}` : ''}`);
  }
  return result;
}

/** Verify a macOS .app extracted from the official zip: signature, signer and Info.plist version. */
export function verifyMacApp(appPath, expectedVersion) {
  runTool('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { timeout: 180000 });
  const details = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', appPath], { encoding: 'utf8', timeout: 60000 });
  const text = `${details.stdout || ''}\n${details.stderr || ''}`;
  const authorities = [...text.matchAll(/^Authority=(.+)$/gm)].map((match) => match[1].trim());
  const signer = authorities.find((authority) => authority.includes('DeepSeek'));
  if (!signer) throw new Error(`macOS 应用签名者不是 DeepSeek：${authorities.join('; ') || '无签名信息'}`);
  const plist = runTool('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(appPath, 'Contents', 'Info.plist')]);
  const version = String(plist.stdout || '').trim();
  if (version !== expectedVersion) throw new Error(`macOS 应用版本不匹配：期望 ${expectedVersion}，实际 ${version || '未知'}`);
  return { status: 'Valid', subject: signer, productVersion: version };
}

export function extractMacZip(zipPath, stagingDir) {
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });
  runTool('/usr/bin/ditto', ['-x', '-k', zipPath, stagingDir], { timeout: 10 * 60 * 1000 });
  const appName = readdirSync(stagingDir).find((name) => name.endsWith('.app'));
  if (!appName) throw new Error(`安装包解压后未找到 .app：${zipPath}`);
  return join(stagingDir, appName);
}

async function ensureMacInstaller(paths, targetVersion, { log = () => {}, fetchImpl = fetch } = {}) {
  mkdirSync(paths.cacheDir, { recursive: true });
  const zipPath = join(paths.cacheDir, `deepseek-harness-${targetVersion}-mac-arm64.zip`);
  const stagingDir = join(paths.cacheDir, `extract-${targetVersion}-mac-arm64`);

  if (existsSync(stagingDir)) {
    const cachedAppName = readdirSync(stagingDir).find((name) => name.endsWith('.app'));
    if (cachedAppName) {
      try {
        const appPath = join(stagingDir, cachedAppName);
        const info = verifyMacApp(appPath, targetVersion);
        log(`复用已校验的 macOS 应用：${appPath}`);
        return { file: zipPath, info: { ...info, appPath, stagingDir } };
      } catch (error) {
        log(`缓存 macOS 应用校验失败，将重新解压：${error?.message ?? error}`);
      }
    }
    rmSync(stagingDir, { recursive: true, force: true });
  }

  const url = officialInstallerUrl(targetVersion, 'darwin');
  if (!existsSync(zipPath)) {
    log(`下载官方 macOS 安装包：${url}`);
    await downloadFile(url, zipPath, log, fetchImpl);
  } else {
    log(`复用已下载的 macOS 安装包：${zipPath}`);
  }

  let appPath;
  try {
    appPath = extractMacZip(zipPath, stagingDir);
  } catch (error) {
    rmSync(stagingDir, { recursive: true, force: true });
    // A cached zip may be truncated; retry once from the official URL.
    log(`解压 macOS 安装包失败，重新下载：${error?.message ?? error}`);
    rmSync(zipPath, { force: true });
    await downloadFile(url, zipPath, log, fetchImpl);
    appPath = extractMacZip(zipPath, stagingDir);
  }

  let info;
  try {
    info = verifyMacApp(appPath, targetVersion);
  } catch (error) {
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(zipPath, { force: true });
    throw error;
  }
  log(`macOS 安装包校验通过：${info.status} / ${info.productVersion} / ${info.subject}`);
  return { file: zipPath, info: { ...info, appPath, stagingDir } };
}

export async function ensureOfficialInstaller(paths, targetVersion, { log = () => {}, fetchImpl = fetch, platform = process.platform } = {}) {
  if (platform === 'darwin') return await ensureMacInstaller(paths, targetVersion, { log, fetchImpl });
  mkdirSync(paths.cacheDir, { recursive: true });
  const file = join(paths.cacheDir, `deepseek-harness-${targetVersion}-win-x64.exe`);
  if (existsSync(file)) {
    try {
      const info = verifyOfficialInstaller(file, targetVersion);
      log(`复用已校验的安装包：${file}`);
      return { file, info };
    } catch (error) {
      log(`缓存安装包校验失败，将重新下载：${error?.message ?? error}`);
      rmSync(file, { force: true });
    }
  }
  const url = officialInstallerUrl(targetVersion);
  log(`下载官方安装包：${url}`);
  await downloadFile(url, file, log, fetchImpl);
  let info;
  try {
    info = verifyOfficialInstaller(file, targetVersion);
  } catch (error) {
    rmSync(file, { force: true });
    throw error;
  }
  log(`安装包校验通过：${info.status} / ${info.productVersion} / ${info.subject}`);
  return { file, info };
}

export function backupState(paths, fromVersion, targetVersion) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = join(paths.backupsDir, `${stamp}-${fromVersion}-to-${targetVersion}`);
  mkdirSync(dir, { recursive: true });
  const storages = join(paths.dshHome, 'storages');
  if (existsSync(storages)) cpSync(storages, join(dir, 'storages'), { recursive: true });
  for (const name of ['package.json', 'pnpm-lock.yaml', 'cordis.patch.yml', 'pnpm-workspace.yaml']) {
    const source = join(paths.profileDir, name);
    if (existsSync(source)) copyFileSync(source, join(dir, `profile-${name}`));
  }
  writeJsonAtomic(join(dir, 'backup.json'), {
    schemaVersion: 1,
    fromVersion,
    targetVersion,
    createdAt: new Date().toISOString(),
    dshHome: paths.dshHome,
    profileDir: paths.profileDir,
    copied: ['storages/', 'profile package.json / pnpm-lock.yaml / cordis.patch.yml / pnpm-workspace.yaml'],
    note: 'sessions/ and logs/ are neither copied nor modified; session logs are append-only and stay in place.',
  });
  return dir;
}

export function applyKnownDowngradeMigrations(paths, targetVersion) {
  const file = join(paths.dshHome, 'storages', 'workspace.json');
  if (!existsSync(file)) return { changed: false, file };
  let doc;
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`无法解析 ${file}：${error?.message ?? error}`);
  }
  const result = migrateWorkspaceForTarget(doc, targetVersion);
  if (result.changed) {
    const tmp = `${file}.downgrade.tmp`;
    writeFileSync(tmp, `${JSON.stringify(result.doc, null, 2)}\n`, 'utf8');
    renameSync(tmp, file);
  }
  return { changed: result.changed, file };
}

export function launchInstallerHelper(paths, pendingPath, log = () => {}) {
  if (process.platform === 'darwin') {
    const helperPath = fileURLToPath(new URL('./mac-helper.mjs', import.meta.url));
    const candidates = ['/usr/local/bin/node', '/opt/homebrew/bin/node', paths.nodeExe];
    const nodeExe = candidates.find((candidate) => existsSync(candidate));
    if (!nodeExe) throw new Error('未找到可用于安装助手的 Node 运行时');
    const child = spawn(nodeExe, [helperPath, pendingPath], {
      cwd: paths.stateDir,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env },
    });
    child.unref();
    log(`已启动 macOS 安装助手（node=${nodeExe}）`);
    return;
  }
  const helperPath = fileURLToPath(new URL('./helper.mjs', import.meta.url));
  const useBundledNode = existsSync(paths.nodeExe);
  const nodeExe = useBundledNode ? paths.nodeExe : process.execPath;
  const env = { ...process.env, DSH_DG_NODE: nodeExe, DSH_DG_HELPER: helperPath, DSH_DG_CONFIG: pendingPath };
  if (!useBundledNode) env.ELECTRON_RUN_AS_NODE = '1';
  // Start-Process lets the helper outlive this host, whose process tree the helper then closes.
  const script = "Start-Process -FilePath $env:DSH_DG_NODE -ArgumentList ('\"' + $env:DSH_DG_HELPER + '\" \"' + $env:DSH_DG_CONFIG + '\"') -WindowStyle Hidden";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  if (result.status !== 0) {
    throw new Error(`无法启动安装助手：${String(result.stderr || result.stdout || result.error?.message || '').trim().slice(-400)}`);
  }
  log(`已启动安装助手（node=${nodeExe}）`);
}

export async function startVersionChange(targetVersion, { paths = resolvePaths(), log = () => {}, fetchImpl = fetch } = {}) {
  const platformInfo = platformSupport(process.platform, process.arch);
  if (!platformInfo.supported) throw new Error(platformInfo.reason ?? '仅支持 Windows x64 与 macOS Apple Silicon（arm64）桌面版');
  if (semver.valid(targetVersion) === null) throw new Error(`版本号无效：${targetVersion}`);
  const installInfo = readInstallInfo(paths);
  const fromVersion = installInfo.version;
  if (targetVersion === fromVersion) throw new Error(`当前已经是 ${fromVersion}，无需切换版本`);
  if (installInfo.purgeApplied) {
    const backup = installInfo.purgeBackup ?? '未找到 app.asar.purge-*.bak';
    throw new Error(`检测到 dsh-purge 解包布局仍在（${paths.asarPath} 不存在，DSH 从 ${join(paths.resourcesDir, 'app')} 运行，原归档备份：${backup}）。为避免官方安装包与 Purge 补丁冲突，请先完整退出 DSH，用官方安装包重装当前版本，或把最新的 app.asar.purge-*.bak 改名回 app.asar，重开 DSH 后再升级或回退。注意：Purge 的还原/完全停用与 /purge revert 只还原宿主补丁，不会恢复 app.asar。`);
  }
  const direction = versionDirection(targetVersion, fromVersion);
  const existing = readJsonFile(paths.pendingPath);
  if (existing && ['awaiting-install', 'installed', 'scanning'].includes(existing.status)) {
    throw new Error(`已有未完成的版本任务（${existing.status}，目标 ${existing.targetVersion}）；请先查看 /downgrade status`);
  }

  const { file: installerPath, info } = await ensureOfficialInstaller(paths, targetVersion, { log, fetchImpl, platform: process.platform });

  let snapshotMeta = null;
  if (readSnapshotOptions(paths).snapshotBeforeSwitch) {
    try {
      snapshotMeta = createSnapshot(paths, { fromVersion, targetVersion, direction, kind: 'switch' });
      log(`已创建切换前回滚快照：${snapshotMeta.id}`);
    } catch (error) {
      throw new Error(`已开启切换前回滚快照，但创建快照失败，已中止切换（可在窗口关闭该选项）：${error?.message ?? error}`);
    }
  }

  const backupDir = backupState(paths, fromVersion, targetVersion);
  log(`已备份 storages 与 profile 配置到 ${backupDir}`);

  let migration = { changed: false };
  let sessionMigration = { changed: false, sessions: 0, events: 0 };
  try {
    if (direction === 'downgrade') {
      migration = applyKnownDowngradeMigrations(paths, targetVersion);
      if (migration.changed) log('workspace.json 已从 v3 还原为 v2（保留全部工作区与会话索引）');
      sessionMigration = migrateSessionLogsForTarget(paths, targetVersion, backupDir, log);
      if (sessionMigration.changed) {
        log(`会话日志兼容处理完成：${sessionMigration.sessions} 个会话，标记 ${sessionMigration.events} 个新版本事件为 ignorable`);
      }
    } else {
      log('升级方向无需降级数据迁移；新版 DSH 启动时会自行升级 workspace 存储');
    }
  } catch (error) {
    try {
      restoreDowngradeBackup(paths, backupDir);
    } catch {
      /* keep the original failure */
    }
    throw new Error(`历史数据迁移失败，已从备份还原：${error?.message ?? error}`);
  }

  mkdirSync(paths.logsDir, { recursive: true });
  const pending = {
    schemaVersion: 1,
    status: 'awaiting-install',
    direction,
    fromVersion,
    targetVersion,
    createdAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    appBundlePath: paths.appBundlePath,
    macAppPath: info.appPath ?? null,
    macStagingDir: info.stagingDir ?? null,
    installDir: paths.installDir,
    exePath: paths.exePath,
    profileDir: paths.profileDir,
    dshHome: paths.dshHome,
    installerPath,
    installerSigner: info.subject,
    backupDir,
    snapshotId: snapshotMeta?.id ?? null,
    migratedWorkspace: migration.changed,
    migratedSessions: sessionMigration.sessions,
    migratedEvents: sessionMigration.events,
    hostPid: process.pid,
    mainPid: process.ppid,
    logFile: join(paths.logsDir, 'helper.log'),
  };

  try {
    writeJsonAtomic(paths.pendingPath, pending);
    launchInstallerHelper(paths, paths.pendingPath, log);
  } catch (error) {
    try {
      restoreDowngradeBackup(paths, backupDir);
    } catch {
      /* best-effort rollback; the backup directory stays available */
    }
    rmSync(paths.pendingPath, { force: true });
    throw new Error(`启动降级失败，已从备份还原历史数据：${error?.message ?? error}`);
  }

  return {
    direction,
    fromVersion,
    targetVersion,
    installerPath,
    backupDir,
    snapshotId: snapshotMeta?.id ?? null,
    migratedWorkspace: migration.changed,
    migratedSessions: sessionMigration.sessions,
    migratedEvents: sessionMigration.events,
    pendingPath: paths.pendingPath,
  };
}

export const startDowngrade = startVersionChange;

async function fetchRegistryMetadata(name, fetchImpl = fetch) {
  const url = `https://registry.npmjs.org/${name.replace('/', '%2F')}`;
  const res = await fetchImpl(url, {
    headers: { accept: 'application/json', 'user-agent': 'dsh-version-control' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`npm registry HTTP ${res.status}`);
  return res.json();
}

export async function runPnpmAdd(paths, name, version, { log = () => {} } = {}) {
  if (!existsSync(paths.pnpmMjs)) throw new Error(`未找到 pnpm：${paths.pnpmMjs}`);
  const useBundledNode = existsSync(paths.nodeExe);
  const nodeExe = useBundledNode ? paths.nodeExe : process.execPath;
  const env = { ...process.env, CI: 'true', NO_COLOR: '1' };
  if (!useBundledNode) env.ELECTRON_RUN_AS_NODE = '1';
  const args = [paths.pnpmMjs, 'add', `${name}@${version}`, '--reporter=append-only'];
  log(`pnpm add ${name}@${version}`);
  return await new Promise((resolve) => {
    const child = spawn(nodeExe, args, { cwd: paths.profileDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const push = (chunk) => {
      output = (output + chunk.toString()).slice(-8000);
    };
    child.stdout.on('data', push);
    child.stderr.on('data', push);
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 5 * 60 * 1000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, error: error.message, output });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, output, error: code === 0 ? undefined : `pnpm 退出码 ${String(code)}` });
    });
  });
}

/** Read installed third-party plugins and check them against one target DSH version. */
export function preflightPluginsForTarget(paths, targetVersion) {
  if (semver.valid(targetVersion) === null) throw new Error(`版本号无效：${targetVersion}`);
  const profile = readJsonFile(join(paths.profileDir, 'package.json'));
  if (!profile) throw new Error(`无法读取 profile：${join(paths.profileDir, 'package.json')}`);
  const entries = [];
  for (const [name, declared] of Object.entries(profile.dependencies ?? {})) {
    if (name === 'dsh-version-control' || name === 'dsh-downgrade' || name.startsWith('@deepseek-ai/')) continue;
    const manifest = readJsonFile(join(paths.profileDir, 'node_modules', ...name.split('/'), 'package.json'));
    if (!manifest) {
      entries.push({ name, declared, installedVersion: null, status: 'unknown', detail: 'node_modules 中未找到' });
      continue;
    }
    const compat = evaluateCompatibility(manifest, targetVersion);
    entries.push({ name, declared, installedVersion: manifest.version, status: compat.status, detail: compat.detail });
  }
  const incompatible = entries.filter((entry) => entry.status === 'incompatible');
  return {
    targetVersion,
    checked: entries.length,
    compatible: entries.filter((entry) => entry.status === 'compatible').length,
    unknown: entries.filter((entry) => entry.status === 'unknown').length,
    incompatible,
    entries,
  };
}

export async function runCompatibilityScan({
  paths = resolvePaths(),
  targetVersion,
  installPackage,
  fetchRegistry,
  log = () => {},
}) {
  if (semver.valid(targetVersion) === null) throw new Error(`版本号无效：${targetVersion}`);
  const install = installPackage ?? ((name, version) => runPnpmAdd(paths, name, version, { log }));
  const registry = fetchRegistry ?? ((name) => fetchRegistryMetadata(name));
  const profilePath = join(paths.profileDir, 'package.json');
  const profile = readJsonFile(profilePath);
  if (!profile) throw new Error(`无法读取 profile：${profilePath}`);

  const entries = [];
  for (const [name, declared] of Object.entries(profile.dependencies ?? {})) {
    if (name === 'dsh-downgrade' || name.startsWith('@deepseek-ai/')) continue;
    const manifestPath = join(paths.profileDir, 'node_modules', ...name.split('/'), 'package.json');
    const manifest = readJsonFile(manifestPath);
    if (!manifest) {
      entries.push({ name, declared, previousVersion: null, installedVersion: null, status: 'unknown', detail: 'node_modules 中未找到', action: 'skipped' });
      continue;
    }
    const compat = evaluateCompatibility(manifest, targetVersion);
    const entry = {
      name,
      declared,
      previousVersion: manifest.version,
      installedVersion: manifest.version,
      status: compat.status,
      detail: compat.detail,
      action: 'kept',
    };
    if (compat.status !== 'incompatible') {
      entries.push(entry);
      log(`保留 ${name}@${manifest.version}（${compat.status}：${compat.detail}）`);
      continue;
    }

    let candidate = null;
    let lookupError = null;
    try {
      candidate = selectCompatibleVersion(await registry(name), targetVersion);
    } catch (error) {
      lookupError = error?.message ?? String(error);
    }
    if (!candidate) {
      entries.push({
        ...entry,
        action: 'not-found',
        note: lookupError ? `查询 npm 失败：${lookupError}` : `未找到适配 ${targetVersion} 的已发布版本`,
      });
      log(`不兼容 ${name}@${manifest.version}（${compat.detail}），未找到兼容版本`);
      continue;
    }
    if (candidate.version === manifest.version) {
      entries.push({ ...entry, action: 'not-found', note: 'npm 上的最新兼容版本与当前版本相同，无法自动切换' });
      continue;
    }

    log(`不兼容 ${name}@${manifest.version}（${compat.detail}），安装 ${name}@${candidate.version}`);
    let result;
    try {
      result = await install(name, candidate.version);
    } catch (error) {
      result = { ok: false, error: error?.message ?? String(error) };
    }
    if (!result || result.ok === false) {
      entries.push({
        ...entry,
        action: 'install-failed',
        targetVersion: candidate.version,
        error: result?.error ?? result?.output ?? '安装失败',
      });
      log(`安装 ${name}@${candidate.version} 失败：${result?.error ?? ''}`);
      continue;
    }
    const after = readJsonFile(manifestPath);
    const afterCompat = after ? evaluateCompatibility(after, targetVersion) : null;
    entries.push({
      ...entry,
      action: 'installed',
      targetVersion: candidate.version,
      switchType: semver.gt(candidate.version, manifest.version) ? 'upgrade' : 'downgrade',
      installedVersion: after?.version ?? candidate.version,
      afterStatus: afterCompat?.status,
      afterDetail: afterCompat?.detail,
    });
    log(`已安装 ${name}@${after?.version ?? candidate.version}（${afterCompat?.status ?? 'unknown'}）`);
  }

  const changed = entries.some((entry) => entry.action === 'installed');
  const unresolved = entries.filter((entry) => ['not-found', 'install-failed'].includes(entry.action)).map((entry) => entry.name);
  return {
    targetVersion,
    scannedAt: new Date().toISOString(),
    profileDir: paths.profileDir,
    changed,
    restartRequired: changed,
    unresolved,
    entries,
  };
}

export function formatScanReport(report) {
  const lines = [`DSH 插件兼容扫描（目标 ${report.targetVersion}，profile ${report.profileDir}）`];
  if (report.entries.length === 0) lines.push('  没有找到可扫描的第三方插件。');
  for (const entry of report.entries) {
    const version = entry.previousVersion ?? entry.declared ?? '?';
    if (entry.action === 'installed') {
      const actionText = entry.switchType === 'upgrade' ? '升级' : '回退';
      lines.push(`  ✓ ${entry.name}@${version} 不兼容（${entry.detail}）→ 已${actionText}到 ${entry.name}@${entry.installedVersion}（${entry.afterStatus ?? 'unknown'}）`);
    } else if (entry.action === 'not-found') {
      lines.push(`  ✗ ${entry.name}@${version} 不兼容（${entry.detail}）→ ${entry.note}`);
    } else if (entry.action === 'install-failed') {
      lines.push(`  ✗ ${entry.name}@${version} 不兼容（${entry.detail}）→ 安装 ${entry.targetVersion} 失败：${entry.error}`);
    } else if (entry.action === 'skipped') {
      lines.push(`  ? ${entry.name} 跳过：${entry.detail}`);
    } else if (entry.status === 'compatible') {
      lines.push(`  ✓ ${entry.name}@${version} 兼容（${entry.detail}）`);
    } else {
      lines.push(`  ? ${entry.name}@${version} 未声明兼容信息，未改动`);
    }
  }
  const installed = report.entries.filter((entry) => entry.action === 'installed').length;
  lines.push(`结果：扫描 ${report.entries.length} 个插件，已切换 ${installed} 个${report.unresolved.length ? `，未解决 ${report.unresolved.length} 个` : ''}。`);  if (report.restartRequired) lines.push('请完整退出并重新打开 DSH，以加载切换后的插件版本。');
  return lines.join('\n');
}

export async function runScanAndRecord(targetVersion, { paths = resolvePaths(), log = () => {}, installPackage, fetchRegistry, detection = 'manual' } = {}) {
  mkdirSync(paths.logsDir, { recursive: true });
  const report = await runCompatibilityScan({ paths, targetVersion, installPackage, fetchRegistry, log });
  report.detection = detection;
  writeJsonAtomic(paths.reportPath, report);
  const pending = readJsonFile(paths.pendingPath);
  if (pending && pending.targetVersion === targetVersion) {
    writeJsonAtomic(paths.pendingPath, {
      ...pending,
      status: 'done',
      scanCompletedAt: report.scannedAt,
      reportPath: paths.reportPath,
      restartRequired: report.restartRequired,
      unresolved: report.unresolved,
    });
  }
  return report;
}

export async function runStartupCheck(ctx, options = {}) {
  const paths = options.paths ?? resolvePaths();
  let current;
  try {
    current = readInstalledVersion(paths);
  } catch {
    return null;
  }
  if (semver.valid(current) === null) return null;
  const pending = readJsonFile(paths.pendingPath);
  const state = readJsonFile(paths.statePath, {}) ?? {};
  let scanTarget = null;
  let detection = null;
  if (pending && ['awaiting-install', 'installed'].includes(pending.status) && pending.targetVersion === current && !pending.scanCompletedAt) {
    scanTarget = current;
    detection = 'downgrade-helper';
  } else if (!pending && state.lastSeenVersion && semver.valid(state.lastSeenVersion) !== null && semver.lt(current, state.lastSeenVersion)) {
    scanTarget = current;
    detection = 'version-drop';
  }
  if (state.lastSeenVersion !== current) {
    writeJsonAtomic(paths.statePath, { ...state, lastSeenVersion: current, updatedAt: new Date().toISOString() });
  }
  if (scanTarget === null) return null;
  if (pending && pending.status === 'awaiting-install') writeJsonAtomic(paths.pendingPath, { ...pending, status: 'scanning' });
  try {
    return await runScanAndRecord(scanTarget, {
      paths,
      log: (message) => console.warn('[dsh-version-control]', message),
      installPackage: options.installPackage,
      fetchRegistry: options.fetchRegistry,
      detection,
    });
  } catch (error) {
    const currentPending = readJsonFile(paths.pendingPath);
    if (currentPending && currentPending.targetVersion === current) {
      writeJsonAtomic(paths.pendingPath, { ...currentPending, status: 'scan-failed', scanError: error?.message ?? String(error) });
    }
    console.warn('[dsh-version-control] 兼容扫描失败:', error?.message ?? error);
    return null;
  }
}

export function formatStatus(paths) {
  const lines = [];
  let current = '未知';
  try {
    current = readInstalledVersion(paths);
  } catch {
    /* show unknown */
  }
  lines.push(`当前 DSH 桌面版：${current}`);
  const pending = readJsonFile(paths.pendingPath);
  if (pending) {
    const direction = pending.direction === 'upgrade' ? '升级' : pending.direction === 'downgrade' ? '回退' : '版本切换';
    lines.push(`${direction}任务：${pending.status}（${pending.fromVersion ?? '?'} → ${pending.targetVersion ?? '?'}）`);
    if (pending.backupDir) lines.push(`备份目录：${pending.backupDir}`);
    if (pending.error) lines.push(`安装错误：${pending.error}`);
    if (pending.scanError) lines.push(`扫描错误：${pending.scanError}`);
    if (pending.finishedAt) lines.push(`安装完成时间：${pending.finishedAt}`);
  } else {
    lines.push('版本任务：无');
  }
  const report = readJsonFile(paths.reportPath);
  if (report) {
    lines.push('');
    lines.push(formatScanReport(report));
  } else {
    lines.push('尚无插件适配报告。');
  }
  return lines.join('\n');
}

export async function executeAction(action, version, options = {}) {
  const paths = options.paths ?? resolvePaths();
  const log = options.log ?? (() => {});
  try {
    if (action === 'list') {
      const current = readInstalledVersion(paths);
      const { upgrades, downgrades } = await listOfficialVersions(current, options.fetchImpl ?? fetch);
      const lines = [`当前 DSH 桌面版：${current}`, '官方发布标签（下载时会校验 Authenticode 签名与版本号）：'];
      lines.push('', '可升级（新于当前版本）：');
      if (upgrades.length === 0) lines.push('  暂无');
      else for (const item of upgrades.slice(0, 12)) lines.push(`  ↑ ${item}`);
      lines.push('', '可降级 / 回退（旧于当前版本）：');
      if (downgrades.length === 0) lines.push('  暂无');
      else for (const item of downgrades.slice(0, 12)) lines.push(`  ↓ ${item}`);
      lines.push('', '用法：/downgrade <版本>（更高=升级，更低=回退），例如 /downgrade 0.3.0-rc.4 或 /downgrade 0.4.0-alpha.2');
      return { isError: false, text: lines.join('\n') };
    }
    if (action === 'preflight') {
      if (typeof version !== 'string' || version.trim() === '') {
        return { isError: true, text: '缺少目标版本，例如：/downgrade preflight 0.4.0-alpha.2' };
      }
      const targetVersion = version.trim();
      const currentVersion = readInstalledVersion(paths);
      if (targetVersion === currentVersion) return { isError: true, text: `当前已经是 ${currentVersion}，无需检查` };
      const result = preflightPluginsForTarget(paths, targetVersion);
      const directionText = semver.gt(targetVersion, currentVersion) ? '升级' : '回退';
      const lines = [`${directionText}前检查（${currentVersion} → ${targetVersion}）：已检查 ${result.checked} 个第三方插件`];
      if (result.incompatible.length > 0) {
        lines.push(`发现 ${result.incompatible.length} 个插件声明不支持目标版本，${directionText}后可能被 DSH 停用：`);
        for (const item of result.incompatible) {
          lines.push(`  - ${item.name}@${item.installedVersion ?? '?'}：${item.detail}`);
        }
        lines.push(`重启后插件会自动尝试为它们安装支持 ${targetVersion} 的兼容版本；若没有兼容版本，它们会保持停用并在适配报告中提示。`);
      } else {
        lines.push(`没有发现明确不支持目标版本的插件（兼容 ${result.compatible} 个，未声明兼容信息 ${result.unknown} 个）。`);
      }
      return { isError: false, text: lines.join('\n') };
    }
    if (action === 'apply' || action === 'downgrade' || action === 'upgrade') {
      if (typeof version !== 'string' || version.trim() === '') {
        return { isError: true, text: '缺少目标版本，例如：/downgrade 0.3.0-rc.4 或 /downgrade 0.4.0-alpha.2' };
      }
      const result = await startVersionChange(version.trim(), { paths, log, fetchImpl: options.fetchImpl });
      const directionText = result.direction === 'upgrade' ? '升级' : '回退';
      const migrationNotes = [];
      if (result.direction === 'upgrade') {
        migrationNotes.push('升级方向无需降级数据迁移；新版本 DSH 启动时会自行升级 workspace 存储。');
      } else {
        migrationNotes.push(result.migratedWorkspace ? 'workspace.json 已从 v3 还原为 v2，工作区与会话索引保持不变。' : 'workspace.json 无需迁移。');
        if (result.migratedSessions > 0) {
          migrationNotes.push(`已兼容处理 ${result.migratedSessions} 个会话日志（把 ${result.migratedEvents} 个 0.4 新事件标记为 ignorable，避免旧版拒绝加载历史）。`);
        } else {
          migrationNotes.push('会话日志无需兼容处理。');
        }
      }
      if (result.snapshotId) migrationNotes.push(`已按选项创建切换前回滚快照：${result.snapshotId}（可在版本控制窗口恢复）`);
      return {
        isError: false,
        text: [
          `已准备将 DSH 从 ${result.fromVersion} ${directionText}到 ${result.targetVersion}。`,
          `官方安装包：${result.installerPath}（签名与版本校验通过）`,
          `历史数据备份：${result.backupDir}`,
          ...migrationNotes,
          '',
          'DSH 将在约 3 秒后自动退出并静默安装，完成后自动重新打开。重新打开后会自动扫描其它插件的兼容性，并把不兼容插件升级或回退到支持目标版本的兼容版本；可用 /downgrade status 查看结果。',
        ].join('\n'),
      };
    }
    if (action === 'scan') {
      const current = readInstalledVersion(paths);
      const report = await runScanAndRecord(current, {
        paths,
        log,
        installPackage: options.installPackage,
        fetchRegistry: options.fetchRegistry,
        detection: 'manual',
      });
      return { isError: false, text: formatScanReport(report) };
    }
    if (action === 'report' || action === 'status') {
      return { isError: false, text: formatStatus(paths) };
    }
    return { isError: true, text: `未知操作：${String(action)}` };
  } catch (error) {
    return { isError: true, text: `操作失败：${error?.message ?? error}` };
  }
}

export async function handleDowngradeCommand(rawInput, options = {}) {
  const args = String(rawInput ?? '').trim().split(/\s+/).filter(Boolean);
  const first = (args[0] ?? '').toLowerCase();
  if (first === '' || first === 'help' || first === '-h' || first === '--help') return { kind: 'success', text: HELP_TEXT };
  if (first === 'list' || first === 'ls') {
    const result = await executeAction('list', undefined, options);
    return { kind: result.isError ? 'error' : 'success', text: result.text };
  }
  if (first === 'scan') {
    const result = await executeAction('scan', undefined, options);
    return { kind: result.isError ? 'error' : 'success', text: result.text };
  }
  if (first === 'status' || first === 'report') {
    const result = await executeAction('report', undefined, options);
    return { kind: result.isError ? 'error' : 'success', text: result.text };
  }
  if (first === 'preflight' || first === 'check') {
    const target = args[1];
    if (target === undefined || semver.valid(target) === null) {
      return { kind: 'error', text: `缺少有效版本号\n\n${HELP_TEXT}` };
    }
    const result = await executeAction('preflight', target, options);
    return { kind: result.isError ? 'error' : 'success', text: result.text };
  }
  if (first === 'upgrade' || first === 'downgrade' || first === 'apply') {
    const target = args[1];
    if (target === undefined || semver.valid(target) === null) {
      return { kind: 'error', text: `缺少有效版本号\n\n${HELP_TEXT}` };
    }
    const result = await executeAction('apply', target, options);
    return { kind: result.isError ? 'error' : 'success', text: result.text };
  }
  if (semver.valid(args[0]) !== null) {
    const result = await executeAction('apply', args[0], options);
    return { kind: result.isError ? 'error' : 'success', text: result.text };
  }
  return { kind: 'error', text: `无法识别的参数：${args.join(' ')}\n\n${HELP_TEXT}` };
}

export function registerTools(ctx, options = {}) {
  if (!ctx.tools || typeof ctx.tools.register !== 'function') return;
  ctx.tools.register({
    name: 'dsh_version_control',
    description: 'DeepSeek Harness (DSH) 版本控制工具（Windows x64）：升级或回退桌面版并自动适配插件。action=list 列出可升级的较新版本和可回退的旧版本；action=preflight + version：切换前排查已安装插件是否支持目标版本，列出升级/回退后可能被停用的插件并提示用户；action=apply + version：目标版本更高则升级、更低则回退；下载并校验官方安装包、备份 .dsh 数据；回退到 0.3.x 时把 workspace.json 从 v3 还原为 v2，并把 0.4 新增的会话事件标记为 ignorable，避免历史对话无法加载；退出并静默安装目标版本后自动重新打开；重新打开后自动扫描其它插件，把不兼容插件升级或回退到支持目标版本的兼容版本。该操作会重启 DSH，仅在用户确认目标版本后调用。action=scan 立即按当前版本扫描并适配插件；action=report 查看版本任务与适配报告。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'preflight', 'apply', 'scan', 'report'], description: '要执行的操作。' },
        version: { type: 'string', description: 'action=preflight / apply 时的目标版本号，例如 0.3.0-rc.4 或 0.4.0-alpha.2。' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' } } },
      render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
    },
    async execute(args) {
      const result = await executeAction(args?.action, args?.version, options);
      if (result.isError) throw new Error(result.text);
      return { text: result.text };
    },
  });
}

export function installCommands(ctx, options = {}) {
  const setup = (host) => {
    const commands = typeof host?.get === 'function' ? host.get('commands') : host?.commands;
    if (!commands || typeof commands.register !== 'function') return;
    for (const name of ['downgrade', 'upgrade']) {
      try {
        commands.register({
          name,
          description: 'DSH 版本控制（升级 / 回退 / 插件适配 / 状态）',
          input: { hint: 'list | <版本> | scan | status | help' },
          handler: async (invocation) => await handleDowngradeCommand(invocation?.rawInput ?? '', options),
        });
      } catch (error) {
        console.warn(`[dsh-version-control] 注册 /${name} 失败:`, error?.message ?? error);
      }
    }
  };
  if (typeof ctx.inject === 'function') ctx.inject(['commands'], setup);
  else setup(ctx);
}

export function scheduleStartupCheck(ctx, options = {}) {
  if (typeof ctx.effect !== 'function') return;
  ctx.effect(() => {
    const timer = setTimeout(() => {
      runStartupCheck(ctx, options).catch((error) => console.warn('[dsh-version-control] 启动检查失败:', error?.message ?? error));
    }, 3000);
    timer.unref?.();
    return () => clearTimeout(timer);
  });
}
