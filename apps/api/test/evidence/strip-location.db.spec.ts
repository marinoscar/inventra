// No stored photo says where it was taken, also when the browser did not remove
// it. Every image here is drawn by the test and its position is invented.
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

import sharp from 'sharp';

import { removeLocation } from '../../src/domain/evidence/evidence.location';
import { call, keep, made, picture, rowOf, store, storedOf, upload, uploadInParts, world, type Evidence } from './harness';

const w = world();

/** Values that can be looked for in the bytes afterwards. */
const DATUM = 'INVENTED-DATUM';
const SECONDS = 48_611;

async function located(format: 'jpeg' | 'png' | 'webp' = 'jpeg'): Promise<Buffer> {
  return sharp(await picture(320, 240, { format }))
    .withExif({
      IFD0: { Make: 'Invented camera' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: `12/1 34/1 ${SECONDS}/1000`, GPSMapDatum: DATUM },
    })
    .withMetadata({ orientation: 6 })
    [format]()
    .toBuffer();
}

const number = (littleEndian: boolean) => {
  const bytes = Buffer.alloc(4);
  if (littleEndian) bytes.writeUInt32LE(SECONDS);
  else bytes.writeUInt32BE(SECONDS);
  return bytes;
};
const saysWhere = (bytes: Buffer) => bytes.includes(DATUM) || bytes.includes(number(true)) || bytes.includes(number(false));
const pixels = (bytes: Buffer) => sharp(bytes).raw().toBuffer();

/** What is stored is what was hashed, says nothing of where, and looks as it did. */
async function expectClean(evidence: Evidence, sent: Buffer, decodable = true) {
  const { object, sha256 } = await storedOf(w, evidence.id);
  const stored = store.get(object.storageKey)!;
  expect(saysWhere(sent)).toBe(true);
  expect(saysWhere(stored)).toBe(false);
  expect(removeLocation(stored)).toBeNull();
  expect(sha256).toBe(createHash('sha256').update(stored).digest('hex'));
  expect(evidence.sizeBytes).toBe(stored.length);
  expect(Number((await rowOf(w, object.id))!.size)).toBe(stored.length);
  if (decodable) {
    expect((await pixels(stored)).equals(await pixels(sent))).toBe(true);
    // Only the location went: which way up stays.
    expect((await sharp(stored).metadata()).orientation).toBe((await sharp(sent).metadata()).orientation);
  }
}

describe('location data', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('is removed from an uploaded %s before it is ready', async (format) => {
    const sent = await located(format);
    const id = await upload(w, w.home, sent, `image/${format}`);
    // Already on upload, whether or not it is ever kept.
    const row = (await rowOf(w, id))!;
    expect(row.status).toBe('ready');
    expect(saysWhere(store.get(row.storageKey)!)).toBe(false);
    await expectClean(await made<Evidence>(w, w.home, '/evidence', { storageObjectId: id, kind: 'photo' }), sent);
  });

  it('is removed from a resumable upload', async () => {
    const sent = await located();
    const storageObjectId = await uploadInParts(w, w.home, sent);
    await expectClean(await made<Evidence>(w, w.home, '/evidence', { storageObjectId, kind: 'photo' }), sent);
  });

  it('is removed when the file was declared as something else', async () => {
    const sent = await located();
    await expectClean(await keep(w, w.home, sent, 'photo', 'application/pdf'), sent);
  });

  it('is removed from a HEIC-shaped original that cannot be decoded', async () => {
    // The container's shape: a file type box, then the Exif item with its TIFF structure.
    const exif = (await sharp(await located()).metadata()).exif!;
    const sent = Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypheic\0\0\0\0mif1heic'),
      Buffer.from('mdat\0\0\0\x06'),
      exif,
      Buffer.from(`<x:xmpmeta><rdf:Description exif:GPSMapDatum="${DATUM}"/></x:xmpmeta>`),
    ]);
    const evidence = await keep(w, w.home, sent, 'photo', 'image/heic');
    expect(evidence).toMatchObject({ mimeType: 'image/heic', previewState: 'failed' });
    await expectClean(evidence, sent, false);
  });

  it('is removed from XMP and from compressed PNG text', async () => {
    const jpeg = await picture(100, 100);
    const xmp = Buffer.from(
      `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description exif:GPSLatitude="12,34N" exif:GPSMapDatum="${DATUM}"><exif:GPSProcessingMethod>${DATUM}</exif:GPSProcessingMethod></rdf:Description></x:xmpmeta>`,
    );
    const header = Buffer.from([0xff, 0xe1, 0, 0]);
    header.writeUInt16BE(xmp.length + 2, 2);
    const cleaned = removeLocation(Buffer.concat([jpeg.subarray(0, 2), header, xmp, jpeg.subarray(2)]))!;
    expect(cleaned.includes(DATUM)).toBe(false);
    expect((await pixels(cleaned)).equals(await pixels(jpeg))).toBe(true);

    const png = await picture(100, 100, { format: 'png' });
    const data = Buffer.concat([Buffer.from('Raw profile type exif\0\0'), deflateSync(Buffer.from(`invented ${DATUM}`))]);
    const chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length, 0);
    chunk.write('zTXt', 4, 'latin1');
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, data.length + 8)), data.length + 8);
    const stripped = removeLocation(Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]))!;
    expect(stripped.includes('Raw profile')).toBe(false);
    expect((await pixels(stripped)).equals(await pixels(png))).toBe(true);
  });

  it('leaves other files alone, whatever is inside them', async () => {
    // An archive that happens to hold a photo's metadata is another feature's file.
    const archive = Buffer.concat([Buffer.from('PK\x03\x04'), await located()]);
    const id = await upload(w, w.home, archive, 'application/octet-stream', 'invented.zip');
    const row = (await rowOf(w, id))!;
    expect(row.status).toBe('ready');
    expect(store.get(row.storageKey)!.equals(archive)).toBe(true);
  });

  it('passes a file larger than evidence can be, which is then refused as evidence', async () => {
    const big = Buffer.concat([await located(), Buffer.alloc(26 * 1024 * 1024)]);
    const storageObjectId = await uploadInParts(w, w.home, big);
    // The declared size is the row's; the fake store holds the same bytes.
    expect((await rowOf(w, storageObjectId))!.status).toBe('ready');
    const res = await call(w, w.home, 'POST', '/evidence', { storageObjectId, kind: 'photo' });
    expect([res.statusCode, res.json().code]).toEqual([400, 'EVIDENCE_TOO_LARGE']);
  });

  it('refuses a photo whose metadata cannot be checked', async () => {
    const crafted = Buffer.concat([await picture(100, 100), Buffer.alloc(8000, Buffer.from('II*\0', 'latin1'))]);
    const id = await upload(w, w.home, crafted);
    expect((await rowOf(w, id))!.status).toBe('failed');

    // Declared as something else, it reaches the register command unprocessed.
    const other = await upload(w, w.home, crafted, 'application/pdf');
    const res = await call(w, w.home, 'POST', '/evidence', { storageObjectId: other, kind: 'photo' });
    expect([res.statusCode, res.json().code]).toEqual([400, 'EVIDENCE_NOT_CHECKABLE']);
  });

  it('leaves a file without any exactly as it was', async () => {
    const plain = await picture(320, 240);
    expect(removeLocation(plain)).toBeNull();
    const evidence = await keep(w, w.home, plain);
    expect(store.get((await storedOf(w, evidence.id)).object.storageKey)!.equals(plain)).toBe(true);
  });
});
