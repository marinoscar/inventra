// Run with `node --test scripts/ci/changed-areas.test.mjs` (CI's `changes` job does, on every run).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AREAS, areasFor, dependenciesKey, isVersionBumpOnly } from './changed-areas.mjs';

const selected = (...files) => AREAS.filter((area) => areasFor(files)[area]);

test('documentation and assistant files need no job', () => {
  assert.deepEqual(selected('README.md', 'apps/cli/README.md', 'docs/images/mock/agent.png', '.claude/agents/docs-dev.md', 'renovate.json'), []);
  assert.deepEqual(selected(), []);
});

test('a workspace selects its own jobs', () => {
  assert.deepEqual(selected('apps/api/src/domain/places/places.service.ts'), ['api', 'api_tests']);
  assert.deepEqual(selected('apps/web/vite.config.ts'), ['web']);
  assert.deepEqual(selected('apps/cli/src/app.ts'), ['cli']);
  assert.deepEqual(selected('evals/capture/score.mjs', 'evals/capture/cases/001-hammer.json', 'scripts/eval-capture.mjs'), ['api']);
  assert.deepEqual(selected('evals/capture/README.md'), []);
});

test('a workspace also selects the jobs whose tests read it', () => {
  assert.deepEqual(selected('apps/web/src/App.tsx'), ['api_tests', 'web']);
  assert.deepEqual(selected('apps/web/package.json'), ['api_tests', 'web']);
  assert.deepEqual(selected('apps/api/src/domain/places/places.controller.ts'), ['api', 'api_tests', 'web']);
  assert.deepEqual(selected('infra/compose/app.env.example'), ['cli']);
});

test('shared and unknown files select everything', () => {
  for (const file of ['package-lock.json', 'package.json', 'tsconfig.base.json', 'packages/shared/slices.json', '.github/workflows/ci.yml', 'scripts/ci/changed-areas.mjs', 'something-new.toml']) {
    assert.deepEqual(selected('README.md', file), AREAS, file);
  }
});

const lock = (own, dependency) =>
  JSON.stringify({ version: own, packages: { '': { version: own }, 'apps/cli': { version: own }, 'node_modules/ink': { version: dependency } } });

test('a release bump is not a change, a dependency upgrade is', () => {
  assert.equal(isVersionBumpOnly('package-lock.json', lock('0.2.1', '7.0.0'), lock('0.3.0', '7.0.0')), true);
  assert.equal(isVersionBumpOnly('package-lock.json', lock('0.2.1', '7.0.0'), lock('0.2.1', '7.1.0')), false);
  assert.equal(isVersionBumpOnly('apps/cli/package.json', '{"version":"1","scripts":{}}', '{"version":"2","scripts":{}}'), true);
  assert.equal(isVersionBumpOnly('apps/cli/package.json', '{"version":"1"}', '{"version":"2","scripts":{}}'), false);
  assert.equal(isVersionBumpOnly('apps/cli/package.json', '', '{"version":"2"}'), false);
  assert.equal(isVersionBumpOnly('packages/shared/slices.json', '{"version":"1"}', '{"version":"2"}'), false);
});

test('the dependencies key follows dependencies, not versions or scripts', () => {
  const manifest = '{"version":"1","dependencies":{"ink":"^7"}}';
  const key = dependenciesKey(lock('1', '7.0.0'), [manifest]);
  assert.equal(dependenciesKey(lock('2', '7.0.0'), ['{"version":"2","scripts":{"a":"b"},"dependencies":{"ink":"^7"}}']), key);
  assert.notEqual(dependenciesKey(lock('1', '7.1.0'), [manifest]), key);
  assert.notEqual(dependenciesKey(lock('1', '7.0.0'), ['{"dependencies":{"ink":"^8"}}']), key);
});
