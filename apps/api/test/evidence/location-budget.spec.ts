// A crafted photo must not hold the event loop, and neither must it keep its
// location by being odd. Every file here is made by the test.
import { crc32, deflateSync } from 'node:zlib';

import sharp from 'sharp';

import { LOCATION_LIMITS, LocationCheckError, removeLocation } from '../../src/domain/evidence/evidence.location';
import { MAX_INPUT_PIXELS, renderPicture } from '../../src/domain/evidence/evidence.render';

const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DATUM = 'INVENTED-DATUM';

function chunk(type: string, data: Buffer): Buffer {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length, 0);
  bytes.write(type, 4, 'latin1');
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, data.length + 8)), data.length + 8);
  return bytes;
}
const zText = (text: Buffer) => chunk('zTXt', Buffer.concat([Buffer.from('Comment\0\0'), deflateSync(text)]));

/** Far more than any budget needs, and far less than the unbounded work took. */
function quickly<T>(work: () => T): T {
  const from = Date.now();
  try {
    return work();
  } finally {
    expect(Date.now() - from).toBeLessThan(4000);
  }
}

/** A little-endian TIFF whose GPS directory holds the given entries, then the datum. */
function tiff(entries: Array<[tag: number, type: number]>): Buffer {
  const gpsAt = 8 + 2 + 12 + 4;
  const valueAt = gpsAt + 2 + entries.length * 12 + 4;
  const bytes = Buffer.alloc(valueAt + DATUM.length);
  bytes.write('II*\0', 0, 'latin1');
  bytes.writeUInt32LE(8, 4);
  bytes.writeUInt16LE(1, 8);
  bytes.writeUInt16LE(0x8825, 10);
  bytes.writeUInt16LE(4, 12);
  bytes.writeUInt32LE(1, 14);
  bytes.writeUInt32LE(gpsAt, 18);
  bytes.writeUInt16LE(entries.length, gpsAt);
  entries.forEach(([tag, type], i) => {
    const at = gpsAt + 2 + i * 12;
    bytes.writeUInt16LE(tag, at);
    bytes.writeUInt16LE(type, at + 2);
    bytes.writeUInt32LE(DATUM.length, at + 4);
    bytes.writeUInt32LE(valueAt, at + 8);
  });
  bytes.write(DATUM, valueAt, 'latin1');
  return bytes;
}

describe('a GPS directory with an odd entry', () => {
  it.each([
    ['a tag GPS does not have', [0x12, 2], [0x9999, 2]],
    ['a type TIFF does not have', [0x12, 2], [0x1d, 99]],
  ] as const)('is still emptied, with %s', (_name, good, odd) => {
    const cleaned = removeLocation(tiff([[...good], [...odd]]))!;
    expect(cleaned.includes(DATUM)).toBe(false);
    expect(removeLocation(cleaned)).toBeNull();
  });

  it('is refused when it is far larger than any real one', () => {
    const entries = Array.from({ length: LOCATION_LIMITS.gpsEntries + 1 }, (): [number, number] => [0x12, 2]);
    expect(() => removeLocation(tiff(entries))).toThrow(LocationCheckError);
  });
});

describe('crafted files', () => {
  it('are refused for millions of TIFF headers', () => {
    const bytes = Buffer.alloc(24 * 1024 * 1024, Buffer.from('II*\0', 'latin1'));
    expect(() => quickly(() => removeLocation(bytes))).toThrow(LocationCheckError);
  });

  it('have compressed PNG text past the budget dropped unopened, not kept', () => {
    // Each opens to 1 MB; the location is in the last, far past the budget.
    const filler = zText(Buffer.alloc(1024 * 1024, 'a'));
    const last = zText(Buffer.from(`<x exif:GPSMapDatum="${DATUM}"/>`));
    const bytes = Buffer.concat([PNG_HEAD, ...Array<Buffer>(3000).fill(filler), last, chunk('IEND', Buffer.alloc(0))]);
    const cleaned = quickly(() => removeLocation(bytes))!;
    expect(cleaned.includes('zTXt')).toBe(true); // those within the budget and clean stay
    expect(cleaned.includes(last)).toBe(false);
    expect(cleaned.length).toBeLessThan(bytes.length / 10);
  });

  it('are refused for endless PNG chunks', () => {
    const empty = chunk('tEXt', Buffer.alloc(0));
    const bytes = Buffer.concat([PNG_HEAD, ...Array<Buffer>(LOCATION_LIMITS.pngChunks + 1).fill(empty)]);
    expect(() => quickly(() => removeLocation(bytes))).toThrow(LocationCheckError);
  });

  it('are refused for endless XMP mentions, and read quickly below that', () => {
    const many = Buffer.alloc(24 * 1024 * 1024, '<x:GPSa>');
    expect(() => quickly(() => removeLocation(many))).toThrow(LocationCheckError);
    const few = Buffer.concat([Buffer.alloc(24 * 1024 * 1024, 'a'), Buffer.from(`<x exif:GPSMapDatum="${DATUM}"/>`)]);
    expect(quickly(() => removeLocation(few))!.includes(DATUM)).toBe(false);
  });
});

describe('preview decoding', () => {
  const flat = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#3a5f7d' }, limitInputPixels: false })
      .jpeg()
      .toBuffer();

  it('takes a 50 megapixel phone photo', async () => {
    await expect(renderPicture(await flat(8192, 6144))).resolves.toMatchObject({ width: 8192, height: 6144 });
  }, 30_000);

  it('refuses a picture past the limit', async () => {
    expect(9000 * 9000).toBeGreaterThan(MAX_INPUT_PIXELS);
    await expect(renderPicture(await flat(9000, 9000))).rejects.toThrow(/pixel limit/);
  }, 30_000);
});
