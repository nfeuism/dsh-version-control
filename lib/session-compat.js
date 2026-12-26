import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import zlib from 'node:zlib';
import semver from 'semver';

// Event types 0.3.0-rc.4 accepts without an `ignorable` marker. Anything else
// written by a newer harness makes the older harness refuse the whole session
// log ("refusing to interpret the log - it was likely written by a newer
// harness"). 0.4.0-alpha.2 added workspace-environment events such as
// `environment/change` to sessions it touched.
export const KNOWN_SESSION_EVENT_TYPES_030_RC4 = new Set([
  'action-cards/decision',
  'agent-preset/selected',
  'agent/inbox/spliced',
  'approval/asked',
  'approval/decided',
  'approval/policy',
  'assistant/attempt',
  'assistant/message',
  'command/done',
  'command/run',
  'compaction/end',
  'compaction/prune',
  'compaction/start',
  'compaction/summary',
  'deliverables/presented',
  'developer/message',
  'feedback/message-delete',
  'feedback/message-put',
  'feedback/record',
  'goal/change',
  'hook/invoked',
  'hook/result',
  'image/offload',
  'job/registered',
  'job/settled',
  'llm/retry',
  'llm/retry-started',
  'model/selection',
  'permission/preset',
  'plan/mode',
  'request/context',
  'request/header',
  'sandbox/mode',
  'schedule/change',
  'session-log-deepseek/delivery-accepted',
  'session/end-seed',
  'session/title',
  'session/title-llm-request',
  'step/end',
  'step/start',
  'subagent/catalog',
  'subagent/descriptor',
  'subagent/model-selection-policy',
  'system/message',
  'team/member',
  'team/message/delivered',
  'team/message/queued',
  'team/mode',
  'team/task',
  'todo/write',
  'tool-workflow/agent-end',
  'tool-workflow/agent-start',
  'tool-workflow/run-end',
  'tool-workflow/run-start',
  'tool/call',
  'tool/ptc-dispatch',
  'tool/ptc-dispatch-start',
  'tool/result',
  'turn/end',
  'turn/start',
  'user/message',
  'web/deepseek-search-llm-request',
  'working-directory/change',
  'workspace-root/change',
  'workspace/changes',
]);

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const SESSION_LOG_NAME = /^session\.v\d+\.jsonl\.zstd$/u;
const SESSION_COMPAT_FROM = '0.4.0-alpha.1';

/**
 * Mark event types unknown to the target harness as `ignorable: true` so the
 * older session validator accepts the log instead of refusing it. Frame
 * boundaries and untouched frames are preserved byte-for-byte.
 */
export function sanitizeSessionLog(buffer, knownTypes) {
  if (typeof zlib.zstdDecompressSync !== 'function' || typeof zlib.zstdCompressSync !== 'function') {
    throw new Error('当前 Node 运行时不支持 zstd，无法迁移会话日志');
  }
  const offsets = [];
  for (let at = buffer.indexOf(ZSTD_MAGIC); at !== -1; at = buffer.indexOf(ZSTD_MAGIC, at + 4)) offsets.push(at);
  if (offsets.length === 0) return { buffer, changedEvents: 0, changedFrames: 0 };

  const parts = [];
  let changedEvents = 0;
  let changedFrames = 0;
  for (let index = 0; index < offsets.length; index += 1) {
    const start = offsets[index];
    const end = index + 1 < offsets.length ? offsets[index + 1] : buffer.length;
    const slice = buffer.subarray(start, end);
    let text;
    try {
      text = zlib.zstdDecompressSync(slice).toString('utf8');
    } catch {
      parts.push(slice);
      continue;
    }
    const lines = text.split('\n');
    const output = [];
    let changed = false;
    for (const line of lines) {
      if (line.trim() === '') {
        output.push(line);
        continue;
      }
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        output.push(line);
        continue;
      }
      if (record && typeof record.type === 'string' && record.type !== 'session'
        && !knownTypes.has(record.type) && record.ignorable !== true) {
        record.ignorable = true;
        changed = true;
        changedEvents += 1;
        output.push(JSON.stringify(record));
      } else {
        output.push(line);
      }
    }
    if (changed) {
      changedFrames += 1;
      const rebuilt = output.join('\n');
      parts.push(zlib.zstdCompressSync(Buffer.from(rebuilt, 'utf8')));
    } else {
      parts.push(slice);
    }
  }
  if (changedEvents === 0) return { buffer, changedEvents: 0, changedFrames: 0 };
  return { buffer: Buffer.concat(parts), changedEvents, changedFrames };
}

function walkSessionLogs(dir, out) {
  let entries;
  try {
    entries = readdirSafe(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkSessionLogs(full, out);
    else if (entry.isFile() && SESSION_LOG_NAME.test(entry.name)) out.push(full);
  }
}

function readdirSafe(dir) {
  return readdirSync(dir, { withFileTypes: true });
}

/**
 * Rewrite session logs written by a newer harness for a 0.3.x target and drop
 * their derived projection-cache files so the older harness rebuilds them.
 */
export function migrateSessionLogsForTarget(paths, targetVersion, backupDir, log = () => {}) {
  if (semver.valid(targetVersion) === null) throw new Error(`无效的目标版本：${targetVersion}`);
  if (!semver.lt(targetVersion, SESSION_COMPAT_FROM)) return { changed: false, sessions: 0, events: 0 };

  const sessionsRoot = join(paths.dshHome, 'sessions');
  if (!existsSync(sessionsRoot)) return { changed: false, sessions: 0, events: 0 };
  const logs = [];
  walkSessionLogs(sessionsRoot, logs);
  const sessions = [];
  let changedEvents = 0;
  let changedSessions = 0;

  for (const file of logs) {
    const original = readFileSync(file);
    const result = sanitizeSessionLog(original, KNOWN_SESSION_EVENT_TYPES_030_RC4);
    if (result.changedEvents === 0) continue;

    const relativePath = relative(paths.dshHome, file);
    const backupFile = join(backupDir, relativePath);
    mkdirSync(dirname(backupFile), { recursive: true });
    copyFileSync(file, backupFile);

    const temp = `${file}.downgrade.tmp`;
    writeFileSync(temp, result.buffer);
    renameSync(temp, file);

    const sessionId = dirname(file).split(/[\\/]/u).pop();
    const cacheFile = join(paths.dshHome, 'storages', 'session_projcache', 'sessions', `${sessionId}.json`);
    if (existsSync(cacheFile)) {
      const cacheBackup = join(backupDir, 'storages', 'session_projcache', 'sessions', `${sessionId}.json`);
      mkdirSync(dirname(cacheBackup), { recursive: true });
      copyFileSync(cacheFile, cacheBackup);
      rmSync(cacheFile, { force: true });
    }

    changedSessions += 1;
    changedEvents += result.changedEvents;
    sessions.push(relativePath);
    log(`会话日志兼容处理：${relativePath}（标记 ${result.changedEvents} 个新版本事件为 ignorable）`);
  }

  return { changed: changedSessions > 0, sessions: changedSessions, events: changedEvents, files: sessions };
}

/** Put workspace documents, session logs and projection caches back from a downgrade backup. */
export function restoreDowngradeBackup(paths, backupDir) {
  const restoreFile = (source, dest) => {
    if (!existsSync(source)) return;
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(source, dest);
  };
  restoreFile(join(backupDir, 'storages', 'workspace.json'), join(paths.dshHome, 'storages', 'workspace.json'));

  const sessionsBackup = join(backupDir, 'sessions');
  if (existsSync(sessionsBackup)) {
    const files = [];
    const collect = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) collect(full);
        else if (entry.isFile()) files.push(full);
      }
    };
    collect(sessionsBackup);
    for (const source of files) restoreFile(source, join(paths.dshHome, relative(backupDir, source)));
  }

  const cacheBackup = join(backupDir, 'storages', 'session_projcache', 'sessions');
  if (existsSync(cacheBackup)) {
    for (const entry of readdirSync(cacheBackup, { withFileTypes: true })) {
      if (entry.isFile()) {
        restoreFile(join(cacheBackup, entry.name), join(paths.dshHome, 'storages', 'session_projcache', 'sessions', entry.name));
      }
    }
  }
}
