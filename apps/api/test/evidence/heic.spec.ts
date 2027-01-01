// HEIC (HEVC, as iPhones write) decoding. The fixtures are invented solid
// colours, made with `heif-enc` from pictures of 320x240: left half blue, right
// half yellow, a red square top left.
//   plain     as stored
//   turned    `irot` 90 degrees clockwise, and EXIF orientation 6 as well
//   mirrored  `imir`, left to right, and EXIF orientation 2 as well
//   located   with an invented GPS position
//   p3        a flat green, (90,180,90) in sRGB, stored as Display P3
//   huge      9216x8704, above the 80 megapixel cap
//   tiled     a `grid` of a blue and a yellow 256x256 tile, turned by `irot`:
//             the shape a phone writes (put together by hand from two tiles)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import sharp from 'sharp';

import { decodeHeic } from '../../src/domain/evidence/evidence.heic';
import { removeLocation } from '../../src/domain/evidence/evidence.location';
import { MAX_INPUT_PIXELS, renderPicture } from '../../src/domain/evidence/evidence.render';
import { sniffMimeType } from '../../src/domain/evidence/evidence.sniff';

const heic = (name: string) => readFileSync(join(__dirname, 'fixtures', `${name}.heic`));
const COLOURS = { blue: [32, 64, 192], yellow: [224, 192, 32], red: [208, 32, 32] } as const;

/** The colour at a point given as fractions of the picture, by name. */
async function colourAt(webp: Buffer, x: number, y: number) {
  const { data, info } = await sharp(webp).raw().toBuffer({ resolveWithObject: true });
  const at = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
  const distance = (colour: readonly number[]) => colour.reduce((sum, value, i) => sum + Math.abs(value - data[at + i]!), 0);
  return Object.entries(COLOURS).sort(([, a], [, b]) => distance(a) - distance(b))[0]![0];
}

const large = async (name: string) => {
  const rendered = await renderPicture(heic(name));
  return { rendered, webp: rendered.files.at(-1)!.bytes };
};

describe('HEIC pictures', () => {
  it('are HEVC-coded fixtures, recognised from their bytes', () => {
    for (const name of ['plain', 'turned', 'mirrored', 'located', 'p3', 'huge', 'tiled']) {
      expect(sniffMimeType(heic(name))).toBe('image/heic');
      expect(heic(name).includes('hvcC')).toBe(true);
      expect(heic(name).includes('av1C')).toBe(false);
    }
  });

  it('are decoded into small versions', async () => {
    const { rendered, webp } = await large('plain');
    expect(rendered).toMatchObject({ width: 320, height: 240, backdrop: 'photo' });
    expect(await sharp(webp).metadata()).toMatchObject({ format: 'webp', width: 320, height: 240 });
    expect(await colourAt(webp, 0.05, 0.05)).toBe('red');
    expect(await colourAt(webp, 0.25, 0.75)).toBe('blue');
    expect(await colourAt(webp, 0.75, 0.75)).toBe('yellow');
  });

  it('are turned once, not a second time by the EXIF orientation', async () => {
    expect(heic('turned').includes('irot')).toBe(true);
    const { rendered, webp } = await large('turned');
    expect(rendered).toMatchObject({ width: 240, height: 320 });
    // A quarter turn clockwise: blue on top, yellow below, the red square top right.
    expect(await colourAt(webp, 0.95, 0.05)).toBe('red');
    expect(await colourAt(webp, 0.25, 0.25)).toBe('blue');
    expect(await colourAt(webp, 0.75, 0.75)).toBe('yellow');
  });

  it('are mirrored once', async () => {
    expect(heic('mirrored').includes('imir')).toBe(true);
    const { webp } = await large('mirrored');
    expect(await colourAt(webp, 0.95, 0.05)).toBe('red');
    expect(await colourAt(webp, 0.25, 0.75)).toBe('yellow');
    expect(await colourAt(webp, 0.75, 0.75)).toBe('blue');
  });

  it('made of tiles, as a phone writes them, are put together and turned', async () => {
    const { rendered, webp } = await large('tiled');
    expect(rendered).toMatchObject({ width: 256, height: 512 });
    expect(await colourAt(webp, 0.5, 0.25)).toBe('blue');
    expect(await colourAt(webp, 0.5, 0.75)).toBe('yellow');
    // The cap is on the whole picture, not on a tile.
    await expect(decodeHeic(heic('tiled'), { maxPixels: 256 * 512 - 1 })).rejects.toThrow('exceeds pixel limit');
  });

  it('have their Display P3 colours converted to sRGB', async () => {
    const { webp } = await large('p3');
    const [r, g, b] = await sharp(webp).raw().toBuffer();
    // Without the profile the stored numbers, about (114,178,100), would show.
    expect(Math.abs(r! - 90)).toBeLessThan(8);
    expect(Math.abs(g! - 180)).toBeLessThan(8);
    expect(Math.abs(b! - 90)).toBeLessThan(8);
  });

  it('still decode after their location is removed', async () => {
    const located = heic('located');
    const cleaned = removeLocation(located)!;
    expect(located.includes('INVENTED-DATUM')).toBe(true);
    expect(cleaned.includes('INVENTED-DATUM')).toBe(false);
    await expect(renderPicture(cleaned)).resolves.toMatchObject({ width: 320, height: 240 });
  });

  it('larger than the cap are refused before a pixel is decoded', async () => {
    await expect(renderPicture(heic('huge'))).rejects.toThrow('exceeds pixel limit');
    // The same refusal for a small file under a smaller cap: it is the size that decides.
    await expect(decodeHeic(heic('plain'), { maxPixels: 320 * 240 - 1 })).rejects.toThrow('exceeds pixel limit');
    expect(9216 * 8704).toBeGreaterThan(MAX_INPUT_PIXELS);
  });

  it('that are broken are refused', async () => {
    const header = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic\0\0\0\0mif1heic invented')]);
    await expect(renderPicture(header)).rejects.toThrow();
    const plain = heic('plain');
    await expect(renderPicture(plain.subarray(0, 200))).rejects.toThrow();
  });

  it('are given up after a time, and the next one is still decoded', async () => {
    await expect(decodeHeic(heic('plain'), { maxPixels: MAX_INPUT_PIXELS, timeoutMs: 1 })).rejects.toThrow('took more than 1 ms');
    await expect(decodeHeic(heic('plain'), { maxPixels: MAX_INPUT_PIXELS })).resolves.toMatchObject({ width: 320, height: 240 });
  });

  it('do not block the API while they are decoded', async () => {
    let ticks = 0;
    const timer = setInterval(() => (ticks += 1), 5);
    await decodeHeic(heic('plain'), { maxPixels: MAX_INPUT_PIXELS });
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(0);
  });
});
