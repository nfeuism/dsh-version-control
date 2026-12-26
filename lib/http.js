import semver from 'semver';
import {
  listOfficialVersions,
  platformSupport,
  preflightPluginsForTarget,
  readInstallInfo,
  readInstalledVersion,
  readJsonFile,
  resolvePaths,
  runScanAndRecord,
  startVersionChange,
} from './runtime.js';
import { listSnapshots, readSnapshotOptions, restoreSnapshot, writeSnapshotOptions } from './snapshots.js';

const MAX_BODY_BYTES = 16 * 1024;
const API_PREFIX = '/dsh-version/';

function headerOf(request, name) {
  const value = request?.headers?.[name] ?? request?.headers?.[String(name).toLowerCase()];
  if (Array.isArray(value)) return String(value[0] ?? '');
  return value === undefined ? '' : String(value);
}

function authorityHostname(authority) {
  const value = String(authority ?? '').trim().toLowerCase();
  if (value === '') return '';
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end >= 0 ? value.slice(1, end) : value;
  }
  const first = value.indexOf(':');
  if (first === -1) return value;
  if (value.indexOf(':', first + 1) !== -1) return value;
  return value.slice(0, first);
}

function isLoopbackHostname(hostname) {
  return hostname === 'localhost'
    || hostname === '::1'
    || hostname === '0:0:0:0:0:0:0:1'
    || /^127\./.test(hostname)
    || /^::ffff:127\./.test(hostname);
}

function sendJson(response, status, data) {
  const body = JSON.stringify(data);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(body);
}

/** Same-origin / loopback guard for local plugin routes (the desktop shell's dsh-app origin is accepted). */
export function allowPluginRequest(request, response, serverHost = '') {
  const host = headerOf(request, 'host').trim();
  const hostname = authorityHostname(host);
  const trusted = new Set();
  const serverHostname = authorityHostname(serverHost);
  if (serverHostname && serverHostname !== '0.0.0.0' && serverHostname !== '::') trusted.add(serverHostname);
  if (host === '' || !(isLoopbackHostname(hostname) || trusted.has(hostname))) {
    sendJson(response, 403, { ok: false, error: '仅允许本机同源访问' });
    return false;
  }
  if (headerOf(request, 'sec-fetch-site').toLowerCase() === 'cross-site') {
    sendJson(response, 403, { ok: false, error: '拒绝跨站请求' });
    return false;
  }
  const origin = headerOf(request, 'origin').trim();
  if (origin !== '') {
    if (origin === 'null') {
      sendJson(response, 403, { ok: false, error: '拒绝不透明来源' });
      return false;
    }
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      sendJson(response, 403, { ok: false, error: '无效来源' });
      return false;
    }
    const sameHost = parsed.host.toLowerCase() === host.toLowerCase();
    const desktopShell = parsed.protocol === 'dsh-app:';
    if (!sameHost && !desktopShell) {
      sendJson(response, 403, { ok: false, error: '拒绝跨源请求' });
      return false;
    }
  }
  return true;
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'));
        request.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求体不是有效 JSON'));
      }
    });
    request.on('error', reject);
  });
}

export function createApiRoutes(paths, log = () => {}) {
  const requireMethod = (request, response, method) => {
    if (request.method === method || (method === 'GET' && request.method === 'HEAD')) return true;
    response.setHeader?.('allow', method);
    sendJson(response, 405, { ok: false, error: `只允许 ${method}` });
    return false;
  };

  const state = async (request, response) => {
    if (!requireMethod(request, response, 'GET')) return;
    let installInfo = null;
    try {
      installInfo = readInstallInfo(paths);
    } catch {
      /* report unsupported host state instead of failing the page */
    }
    const currentVersion = installInfo?.version ?? null;
    const platformInfo = platformSupport();
    sendJson(response, 200, {
      ok: true,
      currentVersion,
      layout: installInfo?.layout ?? null,
      purgeApplied: installInfo?.purgeApplied ?? false,
      purgeBackup: installInfo?.purgeBackup ?? null,
      platform: process.platform,
      arch: process.arch,
      platformLabel: platformInfo.label,
      unsupportedReason: platformInfo.supported ? null : platformInfo.reason,
      supported: platformInfo.supported && currentVersion !== null,
      profileDir: paths.profileDir,
      dshHome: paths.dshHome,
      pending: readJsonFile(paths.pendingPath),
      report: readJsonFile(paths.reportPath),
      state: readJsonFile(paths.statePath),
      snapshotBeforeSwitch: readSnapshotOptions(paths).snapshotBeforeSwitch,
      snapshots: listSnapshots(paths),
    });
  };

  const versions = async (request, response) => {
    if (!requireMethod(request, response, 'GET')) return;
    const installInfo = readInstallInfo(paths);
    const { upgrades, downgrades } = await listOfficialVersions(installInfo.version);
    sendJson(response, 200, {
      ok: true,
      currentVersion: installInfo.version,
      layout: installInfo.layout,
      purgeApplied: installInfo.purgeApplied,
      upgrades,
      downgrades,
    });
  };

  const preflight = async (request, response) => {
    if (!requireMethod(request, response, 'POST')) return;
    const body = await readJsonBody(request);
    const version = typeof body?.version === 'string' ? body.version.trim() : '';
    if (version === '') {
      sendJson(response, 400, { ok: false, error: '缺少目标版本号' });
      return;
    }
    const installInfo = readInstallInfo(paths);
    const currentVersion = installInfo.version;
    if (version === currentVersion) {
      sendJson(response, 400, { ok: false, error: '目标版本与当前版本相同' });
      return;
    }
    const result = preflightPluginsForTarget(paths, version);
    sendJson(response, 200, {
      ok: true,
      currentVersion,
      layout: installInfo.layout,
      purgeApplied: installInfo.purgeApplied,
      direction: semver.gt(version, currentVersion) ? 'upgrade' : 'downgrade',
      ...result,
    });
  };

  const snapshotOption = async (request, response) => {
    if (!requireMethod(request, response, 'POST')) return;
    const body = await readJsonBody(request);
    if (typeof body?.enabled !== 'boolean') {
      sendJson(response, 400, { ok: false, error: '缺少布尔值 enabled' });
      return;
    }
    const options = writeSnapshotOptions(paths, { snapshotBeforeSwitch: body.enabled });
    log(`切换前回滚快照选项：${options.snapshotBeforeSwitch ? '开启' : '关闭'}`);
    sendJson(response, 200, { ok: true, snapshotBeforeSwitch: options.snapshotBeforeSwitch });
  };

  const snapshotRestore = async (request, response) => {
    if (!requireMethod(request, response, 'POST')) return;
    const body = await readJsonBody(request);
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (id === '') {
      sendJson(response, 400, { ok: false, error: '缺少快照 ID' });
      return;
    }
    try {
      const result = restoreSnapshot(paths, id);
      log(`恢复回滚快照：${id}`);
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(response, 409, { ok: false, error: error?.message ?? String(error) });
    }
  };

  const apply = async (request, response) => {
    if (!requireMethod(request, response, 'POST')) return;
    const body = await readJsonBody(request);
    const version = typeof body?.version === 'string' ? body.version.trim() : '';
    if (version === '') {
      sendJson(response, 400, { ok: false, error: '缺少目标版本号' });
      return;
    }
    try {
      const result = await startVersionChange(version, { paths, log });
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(response, 409, { ok: false, error: error?.message ?? String(error) });
    }
  };

  const scan = async (request, response) => {
    if (!requireMethod(request, response, 'POST')) return;
    const targetVersion = readInstalledVersion(paths);
    const report = await runScanAndRecord(targetVersion, { paths, log, detection: 'window' });
    sendJson(response, 200, { ok: true, report });
  };

  return [
    { path: `${API_PREFIX}state`, run: state },
    { path: `${API_PREFIX}versions`, run: versions },
    { path: `${API_PREFIX}preflight`, run: preflight },
    { path: `${API_PREFIX}apply`, run: apply },
    { path: `${API_PREFIX}scan`, run: scan },
    { path: `${API_PREFIX}snapshot-option`, run: snapshotOption },
    { path: `${API_PREFIX}snapshot-restore`, run: snapshotRestore },
  ];
}

/** Register the window's local JSON API on the Host web server. */
export function installHttpApi(ctx, options = {}) {
  if (!ctx || typeof ctx.inject !== 'function') return;
  ctx.inject(['webServer'], (host) => {
    const server = host.webServer ?? (typeof host.get === 'function' ? host.get('webServer') : undefined);
    if (!server || typeof server.register !== 'function') return;
    const paths = options.paths ?? resolvePaths();
    const log = options.log ?? (() => {});
    const routes = createApiRoutes(paths, log);
    host.effect(() => {
      const disposers = [];
      for (const route of routes) {
        const disposer = server.register({
          kind: 'exact',
          path: route.path,
          handler: async (request, response) => {
            try {
              if (!allowPluginRequest(request, response, server.host)) return;
              await route.run(request, response);
            } catch (error) {
              const message = error?.message ?? String(error);
              log(`HTTP ${route.path} 失败: ${message}`);
              if (!response.headersSent && !response.writableEnded) {
                sendJson(response, 500, { ok: false, error: message });
              }
            }
          },
        });
        if (typeof disposer === 'function') disposers.push(disposer);
      }
      return () => {
        for (const dispose of disposers.splice(0).reverse()) {
          try {
            dispose();
          } catch {
            /* route already gone */
          }
        }
      };
    });
  });
}
