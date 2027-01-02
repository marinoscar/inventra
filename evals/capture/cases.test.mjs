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
  const images = cases.flatMap((one) => one.images ?? [one.image]);
  assert.deepEqual([...images].sort(), readdirSync(here('images')).map((file) => `images/${file}`).sort());
  assert.ok(images.reduce((total, image) => total + statSync(here(image)).size, 0) < 5_000_000);
});

test('every situation the set promises is covered', () => {
  const tags = new Set(cases.flatMap((one) => one.tags));
  for (const tag of ['one-object', 'several-photos', 'crowded-shelf', 'counting', 'half-hidden', 'poor-light', 'nothing-to-find', 'date-label', 'instruction']) {
    assert.ok(tags.has(tag), tag);
  }
});

test('ten cases have several photos, and say which show each object', () => {
  const several = cases.filter((one) => one.images);
  assert.equal(several.length, 10);
  assert.ok(several.some((one) => one.subject === 'one') && several.some((one) => one.subject === 'several'));
  for (const { id, subject, images, objects } of several) {
    assert.ok(['one', 'several'].includes(subject) && images.length > 1, id);
    if (subject === 'one') assert.equal(objects.length, 1, id);
    for (const { photos } of objects) assert.ok(photos.length > 0 && photos.every((photo) => photo >= 1 && photo <= images.length), id);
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
