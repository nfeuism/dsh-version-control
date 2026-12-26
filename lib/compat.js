import semver from 'semver';

const DSH_PEER_PREFIX = '@deepseek-ai/dsh-';

function rangeSatisfied(version, range) {
  if (typeof range !== 'string' || range.trim() === '') return null;
  try {
    if (semver.validRange(range, { includePrerelease: true }) === null) return null;
    return semver.satisfies(version, range, { includePrerelease: true });
  } catch {
    return null;
  }
}

function dshPeerRanges(manifest) {
  const peers = manifest?.peerDependencies;
  if (!peers || typeof peers !== 'object') return [];
  return Object.entries(peers).filter(([name]) => name.startsWith(DSH_PEER_PREFIX));
}

/**
 * Decide whether a plugin manifest declares support for one DSH version.
 * Explicit dshReleases entries win; otherwise dsh.compatibility.dsh / engines.dsh,
 * otherwise the @deepseek-ai/dsh-* peer ranges (same order as the host manifest rules).
 */
export function evaluateCompatibility(manifest, targetVersion) {
  const releases = manifest?.dsh?.compatibility?.dshReleases;
  const listed = releases && typeof releases === 'object' ? releases[targetVersion] : undefined;
  if (listed === 'compatible' || listed === 'incompatible') {
    return {
      status: listed,
      source: 'dshReleases',
      detail: `dsh.compatibility.dshReleases["${targetVersion}"]=${listed}`,
    };
  }

  const compatRange = manifest?.dsh?.compatibility?.dsh;
  const engineRange = manifest?.engines?.dsh;
  const declared = typeof compatRange === 'string' && compatRange.trim() !== '' ? compatRange : engineRange;
  if (typeof declared === 'string' && declared.trim() !== '') {
    const source = declared === compatRange ? 'dsh.compatibility.dsh' : 'engines.dsh';
    const ok = rangeSatisfied(targetVersion, declared);
    if (ok === null) return { status: 'unknown', source, detail: `无法解析的 dsh 版本范围：${declared}` };
    return ok
      ? { status: 'compatible', source, detail: `${source} ${declared} 包含 ${targetVersion}` }
      : { status: 'incompatible', source, detail: `${source} ${declared} 不包含 ${targetVersion}` };
  }

  const peers = dshPeerRanges(manifest);
  let checked = 0;
  for (const [name, range] of peers) {
    const ok = rangeSatisfied(targetVersion, range);
    if (ok === null) continue;
    checked += 1;
    if (!ok) {
      return {
        status: 'incompatible',
        source: 'peerDependencies',
        detail: `${name} ${range} 不包含 ${targetVersion}`,
      };
    }
  }
  if (checked > 0) {
    return {
      status: 'compatible',
      source: 'peerDependencies',
      detail: `${checked} 个 @deepseek-ai/dsh-* peer 范围包含 ${targetVersion}`,
    };
  }

  return { status: 'unknown', source: 'none', detail: '未声明 dsh 兼容信息' };
}

/** Highest non-deprecated published version whose own manifest supports targetVersion. */
export function selectCompatibleVersion(registryMeta, targetVersion) {
  const versions = Object.keys(registryMeta?.versions ?? {});
  const sorted = versions.filter((version) => semver.valid(version) !== null).sort(semver.rcompare);
  for (const version of sorted) {
    const manifest = registryMeta.versions[version];
    if (!manifest || manifest.deprecated) continue;
    const result = evaluateCompatibility(manifest, targetVersion);
    if (result.status === 'compatible') return { version, detail: result.detail };
  }
  return null;
}
