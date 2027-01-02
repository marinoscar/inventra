// Writes household.json from things.mjs, and the query pictures of queries.json into
// images/. Every picture is drawn, as in evals/capture. Run from the repository root:
//   node evals/search/generate.mjs
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { render } from './render.mjs';
import { KINDS, PLACES, PROPERTY } from './things.mjs';

const root = dirname(fileURLToPath(import.meta.url));

// Bought over 2026, one month after another in the order written: 1/12 of things in December.
const day = (at) => `2026-${String((at % 12) + 1).padStart(2, '0')}-${String((at % 27) + 1).padStart(2, '0')}`;

const things = KINDS.flatMap(({ base, of }) => of.map(([key, name, more]) => ({ key, name, ...base, ...more }))).map(({ draw, options, quantity = 1, ...thing }, at) => ({
  ...thing,
  quantity,
  acquiredOn: day(at * 5),
  ...(draw ? { picture: { draw, ...(options ? { options } : {}) } } : {}),
}));
const keys = new Set(things.map((thing) => thing.key));
if (keys.size !== things.length) throw new Error('A key is used twice.');
writeFileSync(join(root, 'household.json'), `{\n"property": ${JSON.stringify(PROPERTY)},\n"places": ${JSON.stringify(PLACES)},\n"things": [\n${things.map((thing) => JSON.stringify(thing)).join(',\n')}\n]\n}\n`);

const queries = JSON.parse(readFileSync(join(root, 'queries.json'), 'utf8')).queries;
rmSync(join(root, 'images'), { recursive: true, force: true });
mkdirSync(join(root, 'images'));
for (const [at, query] of queries.filter((each) => each.picture).entries()) {
  const { of, ...view } = query.picture;
  const drawn = of ? things.find((thing) => thing.key === of).picture : {};
  writeFileSync(join(root, 'images', `${query.id}.jpg`), await render({ ...drawn, ...view }, at + 101));
}
console.log(`${things.length} things, ${queries.length} searches.`);
