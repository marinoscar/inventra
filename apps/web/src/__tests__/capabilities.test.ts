import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import capabilities from '../../../../packages/shared/capabilities.json';

const file = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
/** Every route path written in App.tsx and the slices. */
const sources = ['../App.tsx', ...readdirSync(file('../slices')).map((name) => `../slices/${name}`)].map((name) => readFileSync(file(name), 'utf8'));
const routes = new Set(
  sources.flatMap((source) => [...source.matchAll(/\bpath(?:=|:\s*)["']([^"']+)["']/g)].map((match) => `/${match[1]!.replace(/^\//, '')}`)),
);
// The index route.
if (sources[0]!.includes('<Route index')) routes.add('/');

describe('the capability registry', () => {
  it('names only pages that exist', () => {
    const named = capabilities.flatMap((each) => (typeof each.web === 'string' ? [{ id: each.id, page: each.web }] : []));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter(({ page }) => !routes.has(page))).toEqual([]);
  });
});
