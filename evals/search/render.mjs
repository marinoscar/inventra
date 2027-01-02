// One drawn thing as a 768 x 576 JPEG: a thing's own picture (upright, good light),
// or another view of it (turned, mirrored, other background, less light).
import sharp from 'sharp';

import { DRAW, resetIds } from '../capture/drawings.mjs';

const W = 768;
const H = 576;
/** Wall colour, surface colour, where the surface begins. */
const BACKGROUNDS = { plain: ['#d9d6cf', '#b3aea3', 440], wood: ['#cfcac0', '#9c7650', 380], bench: ['#a9afb4', '#6f573d', 400], floor: ['#b7b2a8', '#a29d93', 300], dark: ['#6d7076', '#4c4a47', 420] };

export async function render({ draw, options = {}, background = 'plain', turn = 0, zoom = 1, mirror = false, light = 1, shift = 0 }, seed = 1) {
  resetIds();
  const art = DRAW[draw];
  if (!art) throw new Error(`No drawing "${draw}"`);
  const [wall, surface, from] = BACKGROUNDS[background];
  const s = Math.min((W * 0.62) / art.w, (H * 0.68) / art.h) * zoom;
  const x = W / 2 + shift;
  const y = H / 2 + 10;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${wall}"/><rect y="${from}" width="${W}" height="${H - from}" fill="${surface}"/><ellipse cx="${x}" cy="${y + (art.h * s) / 2}" rx="${(art.w * s) / 2}" ry="16" fill="#000" opacity="0.22"/><g transform="translate(${x} ${y}) rotate(${turn}) scale(${mirror ? -s : s} ${s}) translate(${-art.w / 2} ${-art.h / 2})">${art.draw(options)}</g></svg>`;
  let image = sharp(Buffer.from(svg)).removeAlpha();
  if (light < 1) image = sharp(await image.linear([light, light * 0.95, light * 0.85], [0, 0, 3]).blur(1).png().toBuffer());
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  let state = seed;
  const grain = light < 1 ? 16 : 6;
  for (let at = 0; at < data.length; at += info.channels) {
    const noise = ((state = (state * 16807) % 2147483647) / 2147483647 - 0.5) * grain;
    for (let c = 0; c < info.channels; c += 1) data[at + c] = Math.max(0, Math.min(255, data[at + c] + noise));
  }
  return sharp(data, { raw: info }).jpeg({ quality: 76 }).toBuffer();
}
