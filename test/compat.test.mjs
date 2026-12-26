import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import semver from 'semver';
import { evaluateCompatibility, selectCompatibleVersion } from '../lib/compat.js';

const TARGET = '0.3.0-rc.4';

test('plugin manifest itself is compatible with both README-tested DSH versions', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const version of ['0.3.0-rc.4', '0.4.0-alpha.2']) {
    assert.equal(semver.satisfies(version, pkg.engines.dsh), true, `engines.dsh must admit ${version}`);
    assert.equal(semver.satisfies(version, pkg.dsh.compatibility.dsh), true, `dsh.compatibility.dsh must admit ${version}`);
  }
});

test('declared range decides support and excludes 0.4-only plugins', () => {
  const oldPonytail = { engines: { dsh: '>=0.3.0-0 <=0.3.99' } };
  const newPonytail = { engines: { dsh: '>=0.4.0-alpha.1 <=0.4.99' } };
  assert.equal(evaluateCompatibility(oldPonytail, TARGET).status, 'compatible');
  assert.equal(evaluateCompatibility(newPonytail, TARGET).status, 'incompatible');
});

test('dsh.compatibility.dsh wins over engines.dsh and dshReleases wins over ranges', () => {
  const manifest = {
    engines: { dsh: '>=0.1.0' },
    dsh: { compatibility: { dsh: '>=0.3.0-rc.1 <0.4.0-0' } },
  };
  assert.equal(evaluateCompatibility(manifest, TARGET).status, 'compatible');
  assert.equal(evaluateCompatibility({ ...manifest, dsh: { compatibility: { dsh: '>=0.3.0-rc.1 <0.4.0-0', dshReleases: { [TARGET]: 'incompatible' } } } }, TARGET).status, 'incompatible');
  assert.equal(evaluateCompatibility({ engines: { dsh: '>=0.4.0' }, dsh: { compatibility: { dshReleases: { [TARGET]: 'compatible' } } } }, TARGET).status, 'compatible');
});

test('peerDependencies are used when no explicit dsh range exists', () => {
  const compatible = {
    peerDependencies: {
      '@deepseek-ai/dsh-tools': '>=0.2.2-rc.5',
      '@deepseek-ai/dsh-llm': '>=0.3.0-rc.1 <0.4.0-0',
      'react': '^19.0.0',
    },
  };
  const incompatible = {
    peerDependencies: {
      '@deepseek-ai/dsh-skill': '>=0.4.0-alpha.1 <=0.4.99',
    },
  };
  assert.equal(evaluateCompatibility(compatible, TARGET).status, 'compatible');
  assert.equal(evaluateCompatibility(incompatible, TARGET).status, 'incompatible');
});

test('no metadata is unknown, never guessed incompatible', () => {
  assert.equal(evaluateCompatibility({ name: 'x', version: '1.0.0' }, TARGET).status, 'unknown');
});

test('selectCompatibleVersion picks the highest non-deprecated compatible release', () => {
  const registry = {
    versions: {
      '5.8.1': { engines: { dsh: '>=0.4.0-alpha.1 <=0.4.99' } },
      '5.6.14': { engines: { dsh: '>=0.3.0-0 <=0.3.99' } },
      '5.6.13': { engines: { dsh: '>=0.3.0-0 <=0.3.99' } },
      '5.7.0': { engines: { dsh: '>=0.4.0-alpha.1 <=0.4.99' } },
      '5.6.15': { deprecated: 'broken', engines: { dsh: '>=0.3.0-0 <=0.3.99' } },
      '5.6.16': {},
    },
  };
  assert.deepEqual(selectCompatibleVersion(registry, TARGET), {
    version: '5.6.14',
    detail: 'engines.dsh >=0.3.0-0 <=0.3.99 包含 0.3.0-rc.4',
  });
  assert.equal(selectCompatibleVersion({ versions: { '1.0.0': {} } }, TARGET), null);
});
