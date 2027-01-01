import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { DOMAIN_DEPENDENCIES } from '../src/domain/dependencies';

const DOMAIN_ROOT = join(__dirname, '..', 'src', 'domain');
const ALLOWED: Record<string, readonly string[]> = DOMAIN_DEPENDENCIES;

/** The other contexts a file of `context` imports without being allowed to. */
function violations(file: string, source: string): string[] {
  const context = relative(DOMAIN_ROOT, file).split(sep)[0]!;
  const specifiers = [...source.matchAll(/(?:from|import|require)\s*\(?\s*['"](\.[^'"]+)['"]/g)].map((match) => match[1]!);
  return specifiers
    .map((specifier) => relative(DOMAIN_ROOT, resolve(file, '..', specifier)).split(sep)[0]!)
    .filter((target) => target in ALLOWED && target !== context && !ALLOWED[context]!.includes(target))
    .map((target) => `${context} imports ${target}`);
}

describe('domain context dependencies', () => {
  const contexts = readdirSync(DOMAIN_ROOT, { withFileTypes: true }).filter((entry) => entry.isDirectory());

  it('declare every context folder, and only those', () => {
    expect(contexts.map((entry) => entry.name).sort()).toEqual(Object.keys(ALLOWED).sort());
  });

  it('hold in the source', () => {
    const found = contexts.flatMap((entry) =>
      readdirSync(join(DOMAIN_ROOT, entry.name), { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.ts'))
        .map((name) => join(DOMAIN_ROOT, entry.name, name))
        .flatMap((file) => violations(file, readFileSync(file, 'utf8'))),
    );
    expect(found).toEqual([]);
  });

  it('have no cycle', () => {
    const visit = (context: string, path: string[]): void => {
      expect(path).not.toContain(context);
      ALLOWED[context]!.forEach((next) => visit(next, [...path, context]));
    };
    Object.keys(ALLOWED).forEach((context) => visit(context, []));
  });

  it('catch an import against the direction', () => {
    const file = join(DOMAIN_ROOT, 'places', 'example.ts');
    expect(violations(file, "import { StockModule } from '../stock/stock.module';")).toEqual(['places imports stock']);
    expect(violations(join(DOMAIN_ROOT, 'stock', 'example.ts'), "import { PlacesModule } from '../places/places.module';")).toEqual([]);
  });
});
