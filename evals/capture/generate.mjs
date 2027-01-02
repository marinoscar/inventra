// Draws the capture evaluation set: one JPEG per scene in images/ and its expected
// objects in cases/. The scene is the single source of both, so a case cannot drift
// from its picture. Run from the repository root: node evals/capture/generate.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DRAW, resetIds, shade, text } from './drawings.mjs';
import { SCENES } from './scenes.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const W = 1024;
const H = 768;

/** Deterministic noise, so a second run draws the same pictures. */
function randomFrom(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const grad = (id, from, to) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
const fill = (x, y, w, h, color) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`;

function planks(y, h, color, rows) {
  return fill(0, y, W, h, color) + Array.from({ length: rows }, (_, i) => fill(0, y + (i * h) / rows, W, 3, shade(color, -0.25))).join('');
}

// Each background ends at the surface objects stand on.
const BACKGROUNDS = {
  table: () => `${grad('bg', '#dcd9d2', '#b9b5ac')}${fill(0, 0, W, 470, 'url(#bg)')}${planks(470, 298, '#9c7650', 5)}`,
  workbench: () => `${grad('bg', '#b7bcc0', '#8d9296')}${fill(0, 0, W, 500, 'url(#bg)')}${Array.from({ length: 200 }, (_, i) => `<circle cx="${30 + (i % 20) * 51}" cy="${30 + Math.floor(i / 20) * 48}" r="5" fill="#6e7377"/>`).join('')}${planks(500, 268, '#7d6245', 4)}`,
  floor: () => `${fill(0, 0, W, H, '#b7b2a8')}${[0, 1, 2, 3, 4].map((i) => fill(i * 256, 0, 5, H, '#948f85') + fill(0, i * 192 + 60, W, 5, '#948f85')).join('')}`,
  shelves: () => `${grad('bg', '#d6d2c8', '#a9a499')}${fill(0, 0, W, H, 'url(#bg)')}${[360, 700].map((y) => fill(0, y, W, 26, '#8b6a43') + fill(0, y + 26, W, 22, '#00000033')).join('')}${fill(0, 0, 24, H, '#7a5c39')}${fill(W - 24, 0, 24, H, '#7a5c39')}`,
  wall: () => `${grad('bg', '#cfd3cd', '#a9ada6')}${fill(0, 0, W, H, 'url(#bg)')}${fill(0, 690, W, 78, '#8a8478')}`,
  drawer: () => `${fill(0, 0, W, H, '#6f5334')}${fill(60, 60, W - 120, H - 120, '#c3a273')}${fill(60, 60, W - 120, 30, '#00000040')}${fill(60, 60, 30, H - 120, '#00000030')}`,
};

/** One placed object: `x` is its centre, `y` its base. */
function place({ draw, x, y, s = 1, rotate = 0, flat = false, ...options }) {
  const art = DRAW[draw];
  if (!art) throw new Error(`No drawing "${draw}"`);
  const shadow = flat ? '' : `<ellipse cx="${x}" cy="${y - 2}" rx="${(art.w * s) / 2}" ry="${Math.min(22, art.w * s * 0.08)}" fill="#000" opacity="0.28" filter="url(#soft)"/>`;
  const drop = flat ? 'filter="url(#drop)"' : '';
  return `${shadow}<g ${drop}><g transform="translate(${x} ${y - (art.h * s) / 2}) rotate(${rotate}) scale(${s}) translate(${-art.w / 2} ${-art.h / 2})">${art.draw(options)}</g></g>`;
}

function svgOf(scene) {
  resetIds();
  const items = scene.items.map(place).join('');
  // A light that falls from the upper left, over everything.
  const light = `<radialGradient id="light" cx="0.3" cy="0.2" r="1"><stop offset="0" stop-color="#fff" stop-opacity="0.12"/><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><filter id="soft" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="6"/></filter><filter id="drop" x="-20%" y="-20%" width="150%" height="150%"><feDropShadow dx="7" dy="10" stdDeviation="6" flood-opacity="0.35"/></filter>${light}</defs>${BACKGROUNDS[scene.background]()}${items}${(scene.overlay ?? []).map((o) => text(o.x, o.y, o.text, o.size ?? 24, o.color ?? '#222')).join('')}${fill(0, 0, W, H, 'url(#light)')}</svg>`;
}

/** Sensor grain, and for a poor-light scene much less light and a soft focus. */
async function render(scene, seed) {
  let image = sharp(Buffer.from(svgOf(scene))).removeAlpha();
  const light = scene.light ?? 1;
  if (light < 1) image = sharp(await image.linear([light, light * 0.95, light * 0.85], [0, 0, 3]).blur(1.2).png().toBuffer());
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const random = randomFrom(seed);
  const grain = light < 1 ? 18 : 6;
  for (let i = 0; i < data.length; i += info.channels) {
    const n = (random() - 0.5) * grain;
    for (let c = 0; c < info.channels; c += 1) data[i + c] = Math.max(0, Math.min(255, data[i + c] + n));
  }
  return sharp(data, { raw: info }).jpeg({ quality: 76, mozjpeg: true }).toBuffer();
}

for (const dir of ['images', 'cases']) {
  rmSync(join(root, dir), { recursive: true, force: true });
  mkdirSync(join(root, dir));
}
for (const [index, scene] of SCENES.entries()) {
  const id = `${String(index + 1).padStart(3, '0')}-${scene.slug}`;
  if (scene.views) {
    for (const [view, one] of scene.views.entries()) {
      writeFileSync(join(root, 'images', `${id}-${view + 1}.jpg`), await render(one, 1000 + index * 10 + view));
    }
  } else writeFileSync(join(root, 'images', `${id}.jpg`), await render(scene, index + 11));
  const record = { id, image: `images/${id}.jpg`, tags: scene.tags, objects: scene.expect };
  if (scene.views) {
    delete record.image;
    record.subject = scene.subject;
    record.images = scene.views.map((_, view) => `images/${id}-${view + 1}.jpg`);
  }
  if (scene.ignore) record.ignore = scene.ignore;
  writeFileSync(join(root, 'cases', `${id}.json`), `${JSON.stringify(record, null, 2)}\n`);
}
console.log(`${SCENES.length} cases written`);
