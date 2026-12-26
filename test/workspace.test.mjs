import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateWorkspaceForTarget } from '../lib/workspace.js';

function v3Document() {
  return {
    unit: { name: 'workspace', version: 3 },
    global: {
      initialized: true,
      defaultWorkspaceId: 'w1',
      workspaceIds: ['w1', 'w2'],
      archivedSessionIds: ['session-old'],
      pinnedSessionIds: [],
    },
    tables: {
      workspaces: {
        w1: {
          title: 'default-workspace',
          defaultEnvironmentId: 'e1',
          sessionIds: ['session-a', 'session-b'],
          createdAt: '2026-10-23T08:31:55.409Z',
          updatedAt: '2026-12-26T11:59:14.000Z',
        },
        w2: {
          title: 'DS Bot',
          defaultEnvironmentId: 'e2',
          sessionIds: ['session-c'],
          createdAt: '2026-12-17T10:58:34.260Z',
          updatedAt: '2026-12-17T10:58:34.260Z',
        },
      },
      environments: {
        e1: {
          resources: [{ kind: 'dir', path: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace' }],
          createdAt: '2026-10-23T08:31:55.409Z',
          updatedAt: '2026-10-23T08:31:55.409Z',
        },
        e2: {
          resources: [{ kind: 'dir', path: 'C:\\Users\\demo\\.dsh\\bot\\workspace' }, { kind: 'dir', path: 'C:\\Users\\demo\\extra' }],
          createdAt: '2026-12-17T10:58:34.260Z',
          updatedAt: '2026-12-17T10:58:34.260Z',
        },
      },
    },
  };
}

test('v3 workspace document is rewritten to v2 with paths and all session ids', () => {
  const original = v3Document();
  const before = JSON.stringify(original);
  const { doc, changed } = migrateWorkspaceForTarget(original, '0.3.0-rc.4');
  assert.equal(changed, true);
  assert.equal(JSON.stringify(original), before, 'must not mutate the input document');
  assert.deepEqual(doc.unit, { name: 'workspace', version: 2 });
  assert.deepEqual(Object.keys(doc.tables), ['workspaces']);
  assert.deepEqual(doc.global, original.global);
  assert.deepEqual(doc.tables.workspaces.w1, {
    path: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
    title: 'default-workspace',
    sessionIds: ['session-a', 'session-b'],
    createdAt: '2026-10-23T08:31:55.409Z',
    updatedAt: '2026-12-26T11:59:14.000Z',
  });
  assert.equal(doc.tables.workspaces.w2.path, 'C:\\Users\\demo\\.dsh\\bot\\workspace');
  assert.equal('defaultEnvironmentId' in doc.tables.workspaces.w2, false);
});

test('v2 documents and 0.4 targets are left untouched', () => {
  const v2 = { unit: { name: 'workspace', version: 2 }, global: {}, tables: { workspaces: {} } };
  assert.equal(migrateWorkspaceForTarget(v2, '0.3.0-rc.4').changed, false);

  const v3 = v3Document();
  assert.equal(migrateWorkspaceForTarget(v3, '0.4.0-alpha.2').changed, false);
  assert.equal(migrateWorkspaceForTarget(v3, '0.3.0-rc.5').changed, true);
});

test('unknown versions and missing environment paths are rejected instead of guessed', () => {
  assert.throws(() => migrateWorkspaceForTarget({ unit: { name: 'workspace', version: 4 }, tables: { workspaces: {} } }, '0.3.0-rc.4'), /不支持的 workspace 域版本 4/);
  const broken = v3Document();
  delete broken.tables.environments.e1;
  assert.throws(() => migrateWorkspaceForTarget(broken, '0.3.0-rc.4'), /缺少可用的环境目录/);
  assert.throws(() => migrateWorkspaceForTarget({ unit: { name: 'other', version: 3 }, tables: { workspaces: {} } }, '0.3.0-rc.4'), /不是 workspace 域文档/);
});
