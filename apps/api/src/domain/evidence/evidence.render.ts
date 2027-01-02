/** The small versions of a picture and what is known from looking at it. Pure: bytes in, bytes out. */
import sharp from 'sharp';

import type { Region } from '../picture-source';
import { decodeHeic } from './evidence.heic';
import { heicProfile, withPngProfile } from './evidence.icc';
import { sniffMimeType } from './evidence.sniff';

export const PREVIEW_SIZES = [320, 960, 1920] as const;
export type PreviewSize = (typeof PREVIEW_SIZES)[number];

/**
 * A list shows 50 thumbnails and must load under 1.5 MB: a thumbnail is never
 * larger than this, whatever is in the photo.
 */
export const THUMBNAIL_BUDGET_BYTES = 28_000;
/**
 * The largest picture that is decoded: above the 48 to 64 megapixel photos of
 * phones, far below what a small crafted file could claim. A larger one is kept
 * without small versions.
 */
export const MAX_INPUT_PIXELS = 80_000_000;
/**
 * A card shows the 960: 50 of them stay under 10.5 MB, whatever is in the
 * photos (square noise is just under this at the lowest quality). An ordinary
 * photo is far below it and keeps the first quality.
 */
export const CARD_BUDGET_BYTES = 210_000;
const QUALITIES = [72, 60, 48, 36, 24, 12];
const BUDGETS: Record<PreviewSize, number> = { 320: THUMBNAIL_BUDGET_BYTES, 960: CARD_BUDGET_BYTES, 1920: Infinity };

/** An automatic frame is this much of each side: wide enough that no screen zooms in (`framing.ts`, CONTEXT). */
export const AUTO_FOCUS_SIDE = 0.6;
/** Nearly all of the edge is close to white. */
const WHITE_LEVEL = 238;
const WHITE_SHARE = 0.9;

export interface Rendered {
  /** The right way up. */
  width: number;
  height: number;
  color: string;
  backdrop: 'photo' | 'white';
  focus: Region;
  /** One file per distinct size: a picture is never enlarged, so several sizes may share one. */
  files: { sizes: PreviewSize[]; bytes: Buffer }[];
}

const hex = (value: number) => Math.round(value).toString(16).padStart(2, '0');
const round = (value: number) => Math.round(value * 1e4) / 1e4;

/** A frame around the point the eye goes to, inside the picture. */
export function autoFocus(x: number, y: number): Region {
  const at = (centre: number) => round(Math.min(Math.max(centre - AUTO_FOCUS_SIDE / 2, 0), 1 - AUTO_FOCUS_SIDE));
  return { x: at(x), y: at(y), w: AUTO_FOCUS_SIDE, h: AUTO_FOCUS_SIDE };
}

const INSIDE = { width: PREVIEW_SIZES[2], height: PREVIEW_SIZES[2], fit: 'inside', withoutEnlargement: true } as const;

/** The picture as sRGB pixels, no larger than the largest small version, and its own size the right way up. */
async function decodePicture(bytes: Buffer, maxSide: number) {
  const tooLarge = (width: number, height: number) => {
    if (Math.max(width, height) > maxSide) throw new Error(`Larger than ${maxSide} px a side`);
  };
  if (sniffMimeType(bytes) === 'image/heic') return decodeHeicPicture(bytes, tooLarge);

  // Read from the header: a picture too large is refused before it is decoded.
  const { orientation = 1, width: storedWidth, height: storedHeight } = await sharp(bytes).metadata();
  tooLarge(storedWidth!, storedHeight!);
  // `rotate()` with no angle applies the EXIF orientation. WebP output carries no metadata.
  const decoded = await sharp(bytes, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize(INSIDE)
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const sideways = orientation >= 5;
  return { decoded, width: sideways ? storedHeight! : storedWidth!, height: sideways ? storedWidth! : storedHeight! };
}

/** HEIC arrives the right way up (libheif turns it), so the EXIF orientation is not applied again. */
async function decodeHeicPicture(bytes: Buffer, tooLarge: (width: number, height: number) => void) {
  const { data, width, height } = await decodeHeic(bytes, { maxPixels: MAX_INPUT_PIXELS });
  tooLarge(width, height);
  const resized = sharp(data, { raw: { width, height, channels: 3 }, limitInputPixels: MAX_INPUT_PIXELS }).resize(INSIDE);
  const profile = heicProfile(bytes);
  const toSrgb = async () => {
    // A profile that cannot be read leaves the colours as decoded.
    if (!profile) return null;
    const png = withPngProfile(await resized.clone().png({ compressionLevel: 1 }).toBuffer(), profile);
    return sharp(png).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }).catch(() => null);
  };
  const decoded = (await toSrgb()) ?? (await resized.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }));
  return { decoded, width, height };
}

/** Throws when the bytes cannot be decoded (a broken file). */
export async function renderPicture(bytes: Buffer, maxSide = Infinity): Promise<Rendered> {
  const { decoded, width, height } = await decodePicture(bytes, maxSide);
  const source = () => sharp(decoded.data, { raw: decoded.info });

  const files: Rendered['files'] = [];
  const long = Math.max(decoded.info.width, decoded.info.height);
  for (const size of PREVIEW_SIZES) {
    const previous = files.at(-1);
    // The size before already holds the whole picture.
    if (previous && previous.sizes.at(-1)! >= long) {
      previous.sizes.push(size);
      continue;
    }
    const resized = source().resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });
    let encoded: Buffer = Buffer.alloc(0);
    for (const quality of QUALITIES) {
      encoded = await resized.clone().webp({ quality }).toBuffer();
      if (encoded.length <= BUDGETS[size]) break;
    }
    files.push({ sizes: [size], bytes: encoded });
  }

  // Colour, backdrop and attention are read from a small flat copy.
  const small = await source()
    .flatten({ background: '#ffffff' })
    .resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { data, info } = small;
  const sum = [0, 0, 0];
  let edge = 0;
  let white = 0;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const at = (y * info.width + x) * info.channels;
      const pixel = [data[at]!, data[at + 1] ?? data[at]!, data[at + 2] ?? data[at]!];
      pixel.forEach((channel, i) => (sum[i]! += channel));
      if (x === 0 || y === 0 || x === info.width - 1 || y === info.height - 1) {
        edge += 1;
        if (Math.min(...pixel) >= WHITE_LEVEL) white += 1;
      }
    }
  }
  const pixels = info.width * info.height;

  // The attention strategy says where it looked, in the coordinates of the copy it resized.
  const side = Math.min(info.width, info.height);
  const attention = await sharp(data, { raw: info })
    .resize(side, side, { fit: 'cover', position: sharp.strategy.attention })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { attentionX = info.width / 2, attentionY = info.height / 2 } = attention.info;

  return {
    width,
    height,
    color: `#${sum.map((total) => hex(total / pixels)).join('')}`,
    backdrop: white / edge >= WHITE_SHARE ? 'white' : 'photo',
    focus: autoFocus(attentionX / info.width, attentionY / info.height),
    files,
  };
}
