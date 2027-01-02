#!/usr/bin/env node
// =============================================================================
// Which CI jobs does this change need? (.github/workflows/ci.yml, job `changes`)
//
// Compares the checkout with its base and writes `api`, `api_tests`, `web` and
// `cli` (true or false) plus `deps_key` (the installed-dependencies cache key)
// to GITHUB_OUTPUT.
//
// Two rules:
//   1. When in doubt, run everything: a file no rule names, an unknown base or
//      a manual run selects every area.
//   2. An area is what its checks READ, not only the folder they live in. Some
//      tests read another workspace's files; those links are in RULES. A new
//      test that reads another workspace adds its link here.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const AREAS = ['api', 'api_tests', 'web', 'cli'];

/** The first match wins. `areas: []` means no check reads the file. */
const RULES = [
  // Generated from the capability registry; job `cli` checks it.
  { match: /^docs\/CAPABILITIES\.md$/, areas: ['cli'] },
  { match: /\.md$/, areas: [] },
  { match: /^(docs|\.claude|\.opencode)\//, areas: [] },
  { match: /^(opencode\.json|renovate\.json|\.gitignore)$/, areas: [] },
  // The web's registries test reads each API route's permission from its controller.
  { match: /^apps\/api\/src\/.*\.controller\.ts$/, areas: ['api', 'api_tests', 'web'] },
  { match: /^apps\/api\//, areas: ['api', 'api_tests'] },
  // The identification evaluation runs the API's built code: job `api`.
  { match: /^(evals\/|scripts\/eval-capture\.mjs$)/, areas: ['api'] },
  // The API's conformance suite scans the web's sources and manifest (no AI SDK in the browser).
  { match: /^apps\/web\/(src\/|package\.json$)/, areas: ['web', 'api_tests'] },
  { match: /^apps\/web\//, areas: ['web'] },
  { match: /^apps\/cli\//, areas: ['cli'] },
  // The CLI's tests read infra/, and its job checks infra/ against the platform package.
  { match: /^(infra\/|install\.sh$)/, areas: ['cli'] },
  // Everything else (packages/, the root manifests, .github/, scripts/) is shared: every area.
];

export function areasFor(files) {
  const selected = new Set(files.flatMap((file) => RULES.find((rule) => rule.match.test(file))?.areas ?? AREAS));
  return Object.fromEntries(AREAS.map((area) => [area, selected.has(area)]));
}

const isManifest = (file) => /(^|\/)package(-lock)?\.json$/.test(file);

/** A package.json or package-lock.json without this repository's own version numbers. */
function withoutOwnVersions(text) {
  const json = JSON.parse(text);
  delete json.version;
  for (const [path, entry] of Object.entries(json.packages ?? {})) {
    if (!path.includes('node_modules/')) delete entry.version;
  }
  return JSON.stringify(json);
}

/** True when only our own version numbers moved: a release bump, which no check reads. */
export function isVersionBumpOnly(file, before, after) {
  if (!isManifest(file)) return false;
  try {
    return withoutOwnVersions(before) === withoutOwnVersions(after);
  } catch {
    return false;
  }
}

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'workspaces'];

/**
 * What decides the content of node_modules: the lockfile and every manifest's
 * dependency fields. A version bump keeps the key; a manifest that disagrees
 * with the lockfile changes it, so `npm ci` runs and reports the mismatch.
 */
export function dependenciesKey(lockText, manifestTexts) {
  const manifests = manifestTexts.map((text) => {
    const json = JSON.parse(text);
    return DEPENDENCY_FIELDS.map((field) => json[field] ?? null);
  });
  return createHash('sha256').update(withoutOwnVersions(lockText)).update(JSON.stringify(manifests)).digest('hex').slice(0, 32);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

/** The commit to compare with, or undefined when there is none to trust. */
function findBase({ EVENT, BEFORE }) {
  // HEAD is GitHub's merge of the pull request into its base, so its first parent is that base.
  if (EVENT === 'pull_request') return git('rev-parse', 'HEAD^1').trim();
  if (EVENT === 'push' && /^[0-9a-f]{40}$/.test(BEFORE ?? '') && !/^0+$/.test(BEFORE)) {
    git('fetch', '--quiet', '--depth=1', 'origin', BEFORE);
    return BEFORE;
  }
  return undefined;
}

/** The files that differ from `base`; both names of a renamed file, and no version-only bumps. */
export function changedFiles(base) {
  const files = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').split('\0').filter(Boolean);
  const show = (ref, file) => {
    try {
      return git('show', `${ref}:${file}`);
    } catch {
      return ''; // added or deleted: not valid JSON, so never taken for a bump
    }
  };
  return files.filter((file) => !(isManifest(file) && isVersionBumpOnly(file, show(base, file), show('HEAD', file))));
}

function main() {
  let base;
  try {
    base = findBase(process.env);
  } catch (error) {
    console.log(`No base to compare with (${error.message.split('\n')[0]}).`);
  }
  const files = base && changedFiles(base);
  console.log(files ? `Compared with ${base}:\n${files.map((file) => `  ${file}`).join('\n') || '  nothing a check reads'}` : 'Running everything.');

  const manifests = git('ls-files', '-z', 'package.json', '*/package.json').split('\0').filter(Boolean);
  const read = (file) => readFileSync(file, 'utf8');
  const outputs = {
    ...(files ? areasFor(files) : Object.fromEntries(AREAS.map((area) => [area, true]))),
    deps_key: dependenciesKey(read('package-lock.json'), manifests.map(read)),
  };
  const text = Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join('');
  console.log(text);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
