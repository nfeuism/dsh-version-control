import {
  appendFileSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const cfgPath = process.argv[2];
if (!cfgPath) process.exit(2);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const log = (message) => {
  try {
    appendFileSync(cfg.logFile, `[${new Date().toISOString()}] ${message}\n`);
  } catch {
    /* best effort */
  }
};

function writePending(patch) {
  const current = JSON.parse(readFileSync(cfgPath, 'utf8'));
  const next = { ...current, ...patch };
  const tmp = `${cfgPath}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  renameSync(tmp, cfgPath);
}

function readBundleVersion(appPath) {
  const result = spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(appPath, 'Contents', 'Info.plist')], {
    encoding: 'utf8',
    timeout: 30000,
  });
  return result.status === 0 ? String(result.stdout || '').trim() : null;
}

async function stopDsh() {
  const pids = [...new Set([cfg.mainPid, cfg.hostPid].filter((pid) => Number.isInteger(pid) && pid > 0 && pid !== process.pid))];
  for (const pid of pids) {
    if (alive(pid)) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
  for (let i = 0; i < 25 && pids.some((pid) => alive(pid)); i += 1) await sleep(200);
  for (const pid of pids) {
    if (alive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
  }
  for (let i = 0; i < 15 && pids.some((pid) => alive(pid)); i += 1) await sleep(200);
  log(`DSH stopped (${pids.join(', ')})`);
}

function relaunch(appPath) {
  if (!existsSync(appPath)) return;
  const result = spawnSync('/usr/bin/open', ['-na', appPath], { encoding: 'utf8', timeout: 30000 });
  if (result.status !== 0) log(`open -na failed (${String(result.status)}): ${String(result.stderr || result.stdout || '').trim().slice(-300)}`);
  else log(`relaunched ${appPath}`);
}

async function main() {
  log(`mac helper start: target=${cfg.targetVersion} mainPid=${cfg.mainPid} hostPid=${cfg.hostPid} app=${cfg.appBundlePath}`);
  if (cfg.platform !== 'darwin') throw new Error(`mac helper expected platform=darwin, got ${String(cfg.platform)}`);
  await sleep(3000);
  await stopDsh();
  await sleep(800);

  const targetApp = cfg.appBundlePath;
  const newApp = cfg.macAppPath;
  if (typeof targetApp !== 'string' || !targetApp.endsWith('.app')) throw new Error(`无效的应用路径：${String(targetApp)}`);
  if (typeof newApp !== 'string' || !existsSync(newApp)) throw new Error(`已校验的新版本应用不存在：${String(newApp)}`);
  const newVersion = readBundleVersion(newApp);
  if (newVersion !== cfg.targetVersion) throw new Error(`新版本应用版本为 ${String(newVersion)}，期望 ${cfg.targetVersion}`);

  const parent = dirname(targetApp);
  const stamp = Date.now();
  const stagedApp = join(parent, `.dsh-version-control-staging-${stamp}.app`);
  const oldApp = join(parent, `.dsh-version-control-old-${stamp}.app`);

  const copy = spawnSync('/usr/bin/ditto', [newApp, stagedApp], { encoding: 'utf8', timeout: 10 * 60 * 1000 });
  if (copy.status !== 0) {
    rmSync(stagedApp, { recursive: true, force: true });
    throw new Error(`复制新版本应用到 ${parent} 失败：${String(copy.stderr || copy.stdout || '').trim().slice(-400)}`);
  }

  let movedOld = false;
  let installedNew = false;
  try {
    if (existsSync(targetApp)) {
      renameSync(targetApp, oldApp);
      movedOld = true;
    }
    renameSync(stagedApp, targetApp);
    installedNew = true;
    const installedVersion = readBundleVersion(targetApp);
    if (installedVersion !== cfg.targetVersion) {
      throw new Error(`安装后版本为 ${String(installedVersion)}，期望 ${cfg.targetVersion}`);
    }
    relaunch(targetApp);
    writePending({
      status: 'installed',
      installedVersion,
      exitCode: 0,
      error: null,
      finishedAt: new Date().toISOString(),
    });
    log(`result ok=true installedVersion=${String(installedVersion)}`);
    if (movedOld) {
      try {
        rmSync(oldApp, { recursive: true, force: true });
      } catch (error) {
        log(`old app cleanup failed: ${error?.message ?? error}`);
      }
    }
    if (typeof cfg.macStagingDir === 'string' && cfg.macStagingDir.includes('dsh-version-control')) {
      try {
        rmSync(cfg.macStagingDir, { recursive: true, force: true });
      } catch {
        /* extracted cache can stay */
      }
    }
  } catch (error) {
    // Put the previous app bundle back when anything after the swap fails.
    try {
      if (installedNew && existsSync(targetApp)) rmSync(targetApp, { recursive: true, force: true });
      if (movedOld && existsSync(oldApp)) renameSync(oldApp, targetApp);
      rmSync(stagedApp, { recursive: true, force: true });
    } catch (rollbackError) {
      log(`rollback failed: ${rollbackError?.message ?? rollbackError}`);
    }
    throw error;
  }
}

main().catch((error) => {
  log(`helper fatal: ${error?.stack ?? error}`);
  try {
    writePending({ status: 'install-failed', error: String(error?.message ?? error), finishedAt: new Date().toISOString() });
  } catch {
    /* best effort */
  }
  try {
    if (existsSync(cfg.appBundlePath)) relaunch(cfg.appBundlePath);
  } catch {
    /* best effort */
  }
});
