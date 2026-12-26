import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import zlib from 'node:zlib';
import {
  KNOWN_SESSION_EVENT_TYPES_030_RC4,
  migrateSessionLogsForTarget,
  restoreDowngradeBackup,
  sanitizeSessionLog,
} from '../lib/session-compat.js';

function frame(lines) {
  // One compression call per appended batch, mirroring the JSONL zstd framing.
  return zlib.zstdCompressSync(Buffer.from(`${lines.join('\n')}\n`, 'utf8'));
}

function buildLog(unknownIgnorable = false) {
  const header = { type: 'session', version: 4, id: 'session-test', createdAt: 1, cwd: 'C:\\ws' };
  const known = { type: 'user/message', seq: 0, time: 2, data: { message: { role: 'user', content: [{ type: 'text', text: 'hi' }] } } };
  const unknown = { type: 'environment/change', seq: 1, time: 3, data: { id: 'env-1' }, ...(unknownIgnorable ? { ignorable: true } : {}) };
  const already = { type: 'plugin:translator/request', seq: 2, time: 4, data: {}, ignorable: true };
  return Buffer.concat([frame([JSON.stringify(header), JSON.stringify(known)]), frame([JSON.stringify(unknown)]), frame([JSON.stringify(already)])]);
}

function decodeFrames(buffer) {
  const offsets = [];
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
  for (let at = buffer.indexOf(magic); at !== -1; at = buffer.indexOf(magic, at + 4)) offsets.push(at);
  return offsets.map((start, index) => {
    const end = index + 1 < offsets.length ? offsets[index + 1] : buffer.length;
    return zlib.zstdDecompressSync(buffer.subarray(start, end)).toString('utf8');
  });
}

test('sanitizeSessionLog marks only unknown non-ignorable events and keeps known events intact', () => {
  const original = buildLog();
  const result = sanitizeSessionLog(original, KNOWN_SESSION_EVENT_TYPES_030_RC4);
  assert.equal(result.changedEvents, 1);
  assert.equal(result.changedFrames, 1);
  assert.notEqual(result.buffer.length, 0);

  const frames = decodeFrames(result.buffer);
  assert.equal(frames.length, 3);
  const first = JSON.parse(frames[0].split('\n')[0]);
  const known = JSON.parse(frames[0].split('\n')[1]);
  const fixed = JSON.parse(frames[1].trim());
  const already = JSON.parse(frames[2].trim());
  assert.equal(first.type, 'session');
  assert.deepEqual(known, { type: 'user/message', seq: 0, time: 2, data: { message: { role: 'user', content: [{ type: 'text', text: 'hi' }] } } });
  assert.equal(fixed.type, 'environment/change');
  assert.equal(fixed.seq, 1);
  assert.equal(fixed.ignorable, true);
  assert.deepEqual(fixed.data, { id: 'env-1' });
  assert.equal(already.ignorable, true);
  assert.equal(already.type, 'plugin:translator/request');

  // Untouched frames stay byte-identical.
  const originalOffsets = [];
  for (let at = original.indexOf(Buffer.from([0x28, 0xb5, 0x2f, 0xfd])); at !== -1; at = original.indexOf(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), at + 4)) originalOffsets.push(at);
  const resultOffsets = [];
  for (let at = result.buffer.indexOf(Buffer.from([0x28, 0xb5, 0x2f, 0xfd])); at !== -1; at = result.buffer.indexOf(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), at + 4)) resultOffsets.push(at);
  assert.equal(originalOffsets.length, resultOffsets.length);
  assert.deepEqual(original.subarray(originalOffsets[0], originalOffsets[1]), result.buffer.subarray(resultOffsets[0], resultOffsets[1]));
  assert.deepEqual(original.subarray(originalOffsets[2]), result.buffer.subarray(resultOffsets[2]));

  // Idempotent once the unknown event is ignorable.
  const second = sanitizeSessionLog(result.buffer, KNOWN_SESSION_EVENT_TYPES_030_RC4);
  assert.equal(second.changedEvents, 0);
});

test('migrateSessionLogsForTarget rewrites affected logs, backs them up, clears stale projection cache and is idempotent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-session-'));
  try {
    const dshHome = join(dir, '.dsh');
    const sessionFile = join(dshHome, 'sessions', '--ws--', 'session-test', 'session.v4.jsonl.zstd');
    const cacheFile = join(dshHome, 'storages', 'session_projcache', 'sessions', 'session-test.json');
    mkdirSync(dirname(sessionFile), { recursive: true });
    mkdirSync(dirname(cacheFile), { recursive: true });
    const original = buildLog();
    writeFileSync(sessionFile, original);
    writeFileSync(cacheFile, '{"version":7}');
    const backupDir = join(dir, 'backup');
    const logs = [];

    const result = migrateSessionLogsForTarget({ dshHome }, '0.3.0-rc.4', backupDir, (line) => logs.push(line));
    assert.deepEqual({ changed: result.changed, sessions: result.sessions, events: result.events }, { changed: true, sessions: 1, events: 1 });
    assert.equal(existsSync(join(backupDir, 'sessions', '--ws--', 'session-test', 'session.v4.jsonl.zstd')), true);
    assert.deepEqual(readFileSync(join(backupDir, 'sessions', '--ws--', 'session-test', 'session.v4.jsonl.zstd')), original);
    assert.equal(existsSync(cacheFile), false);
    assert.equal(readFileSync(join(backupDir, 'storages', 'session_projcache', 'sessions', 'session-test.json'), 'utf8'), '{"version":7}');
    const events = decodeFrames(readFileSync(sessionFile)).map((text) => JSON.parse(text.trim().split('\n')[0]));
    assert.equal(events[1].type, 'environment/change');
    assert.equal(events[1].ignorable, true);
    assert.equal(logs.some((line) => line.includes('session-test')), true);

    const again = migrateSessionLogsForTarget({ dshHome }, '0.3.0-rc.4', backupDir);
    assert.equal(again.changed, false);

    // Restoring the backup puts the original log and cache back.
    restoreDowngradeBackup({ dshHome }, backupDir);
    assert.deepEqual(readFileSync(sessionFile), original);
    assert.equal(readFileSync(cacheFile, 'utf8'), '{"version":7}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migrateSessionLogsForTarget leaves logs alone for 0.4 targets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-downgrade-session-040-'));
  try {
    const dshHome = join(dir, '.dsh');
    const sessionFile = join(dshHome, 'sessions', '--ws--', 'session-test', 'session.v4.jsonl.zstd');
    mkdirSync(dirname(sessionFile), { recursive: true });
    const original = buildLog();
    writeFileSync(sessionFile, original);
    const result = migrateSessionLogsForTarget({ dshHome }, '0.4.0-alpha.2', join(dir, 'backup'));
    assert.equal(result.changed, false);
    assert.deepEqual(readFileSync(sessionFile), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
