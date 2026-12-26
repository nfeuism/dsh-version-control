import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { readAsarVersion } from './asar.js';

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

async function main() {
  log(`helper start: target=${cfg.targetVersion} mainPid=${cfg.mainPid} hostPid=${cfg.hostPid}`);
  await sleep(3000);
  if (alive(cfg.mainPid)) {
    const result = spawnSync('taskkill', ['/PID', String(cfg.mainPid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
    log(`taskkill main ${cfg.mainPid} status=${result.status}`);
  }
  if (cfg.hostPid !== process.pid && alive(cfg.hostPid)) {
    spawnSync('taskkill', ['/PID', String(cfg.hostPid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
  }
  for (let i = 0; i < 40 && alive(cfg.mainPid); i += 1) await sleep(250);
  await sleep(1500);

  let exitCode = null;
  let installError = null;
  try {
    const result = spawnSync(cfg.installerPath, ['/S'], {
      cwd: dirname(cfg.installerPath),
      encoding: 'utf8',
      timeout: 30 * 60 * 1000,
      windowsHide: true,
    });
    exitCode = result.status;
    if (result.error) installError = result.error.message;
    log(`installer exit=${String(exitCode)}${installError ? ` error=${installError}` : ''}`);
  } catch (error) {
    installError = error?.message ?? String(error);
    log(`installer threw: ${installError}`);
  }

  let installedVersion = null;
  let verifyError = null;
  try {
    installedVersion = readAsarVersion(join(cfg.installDir, 'resources', 'app.asar'));
  } catch (error) {
    verifyError = error?.message ?? String(error);
  }
  const ok = exitCode === 0 && installedVersion === cfg.targetVersion;
  writePending({
    status: ok ? 'installed' : 'install-failed',
    installedVersion,
    exitCode,
    error: installError ?? verifyError ?? (ok ? null : `安装后版本为 ${installedVersion}，期望 ${cfg.targetVersion}`),
    finishedAt: new Date().toISOString(),
  });
  log(`result ok=${String(ok)} installedVersion=${String(installedVersion)}`);

  if (existsSync(cfg.exePath)) {
    try {
      const child = spawn(cfg.exePath, [], { cwd: cfg.installDir, detached: true, stdio: 'ignore' });
      child.unref();
      log('relaunched DSH');
    } catch (error) {
      log(`relaunch failed: ${error?.message ?? error}`);
    }
  }
}

main().catch((error) => {
  log(`helper fatal: ${error?.stack ?? error}`);
  try {
    writePending({ status: 'install-failed', error: String(error?.message ?? error), finishedAt: new Date().toISOString() });
  } catch {
    /* best effort */
  }
});
