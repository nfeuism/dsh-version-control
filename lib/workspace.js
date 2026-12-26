import semver from 'semver';

// 0.4.0-alpha.1 moved the workspace domain from version 2 (one directory path
// per workspace) to version 3 (environments table + defaultEnvironmentId).
// 0.3.x refuses the version-3 unit, which makes every workspace and its
// sessionIds disappear from the UI even though the session logs still exist.
const WORKSPACE_V3_FROM = '0.4.0-alpha.1';

/**
 * Rewrite a workspace domain document into the shape the target desktop version
 * understands. Only the known v3 -> v2 back-migration is applied; anything
 * else is rejected instead of guessing.
 */
export function migrateWorkspaceForTarget(doc, targetVersion) {
  if (!doc || typeof doc !== 'object' || doc.unit?.name !== 'workspace') {
    throw new Error('不是 workspace 域文档（unit.name !== "workspace"）');
  }
  if (!doc.tables || typeof doc.tables.workspaces !== 'object' || doc.tables.workspaces === null) {
    throw new Error('workspace 域文档缺少 tables.workspaces');
  }
  if (semver.valid(targetVersion) === null) throw new Error(`无效的目标版本：${targetVersion}`);
  if (!semver.lt(targetVersion, WORKSPACE_V3_FROM)) return { doc, changed: false };

  const current = doc.unit.version;
  if (current === 2) return { doc, changed: false };
  if (current !== 3) throw new Error(`不支持的 workspace 域版本 ${current}（仅支持把 v3 还原为 v2）`);

  const environments = doc.tables.environments ?? {};
  const workspaces = {};
  for (const [id, record] of Object.entries(doc.tables.workspaces)) {
    const env = record?.defaultEnvironmentId ? environments[record.defaultEnvironmentId] : undefined;
    const resource = Array.isArray(env?.resources) ? env.resources[0] : undefined;
    if (!resource || resource.kind !== 'dir' || typeof resource.path !== 'string' || resource.path === '') {
      throw new Error(`workspace ${id} 缺少可用的环境目录，无法还原为 v2`);
    }
    workspaces[id] = {
      path: resource.path,
      title: record.title,
      sessionIds: record.sessionIds,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  return {
    doc: {
      ...doc,
      unit: { ...doc.unit, version: 2 },
      tables: { workspaces },
    },
    changed: true,
  };
}
