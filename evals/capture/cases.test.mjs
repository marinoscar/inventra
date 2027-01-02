// The cases agree with the category registry and with the pictures on disk.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { CATEGORIES } = createRequire(import.meta.url)('../../packages/shared/categories.js');
const here = (path) => new URL(path, import.meta.url);
const cases = readdirSync(here('cases')).map((file) => JSON.parse(readFileSync(here(`cases/${file}`), 'utf8')));

test('at least 60 cases, one per picture, small in all', () => {
  assert.ok(cases.length >= 60);
  assert.deepEqual(cases.map((one) => one.image).sort(), readdirSync(here('images')).map((file) => `images/${file}`).sort());
  assert.ok(cases.reduce((total, one) => total + statSync(here(one.image)).size, 0) < 5_000_000);
});

test('every situation the set promises is covered', () => {
  const tags = new Set(cases.flatMap((one) => one.tags));
  for (const tag of ['one-object', 'crowded-shelf', 'counting', 'half-hidden', 'poor-light', 'nothing-to-find', 'date-label', 'instruction']) {
    assert.ok(tags.has(tag), tag);
  }
});

test('categories, attributes and dates exist in the registry', () => {
  for (const { id, objects } of cases) {
    for (const object of objects) {
      const definitions = [object.category].flat().map((category) => CATEGORIES.find((one) => one.id === category));
      assert.ok(object.names.length > 0 && definitions.every(Boolean), id);
      assert.ok([object.count].flat().every((count) => count === null || Number.isInteger(count)), id);
      assert.ok([true, false, null].includes(object.shouldAsk), id);
      for (const [key, value] of Object.entries(object.attributes)) {
        const attribute = definitions[0].attributes.find((one) => one.key === key);
        assert.ok(attribute, `${id}: ${definitions[0].id} has no ${key}`);
        for (const option of [value].flat()) {
          if (attribute.type === 'choice') assert.ok(attribute.choices.includes(option), `${id}: ${key} ${option}`);
          else assert.equal(typeof option, attribute.type === 'text' ? 'string' : attribute.type, `${id}: ${key}`);
        }
      }
      if (object.expiresOn) assert.ok(definitions[0].expires && /^\d{4}-\d{2}-\d{2}$/.test(object.expiresOn), id);
    }
  }
});
