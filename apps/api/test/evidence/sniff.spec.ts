import { sniffMimeType } from '../../src/domain/evidence/evidence.sniff';
import { createEvidenceSchema, createLinkSchema } from '../../src/domain/evidence/evidence.schemas';

const bytes = (...parts: Array<string | number[]>) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
/** An ISO media header: box size, `ftyp`, major brand, minor version, compatible brands. */
const ftyp = (major: string, ...brands: string[]) => bytes([0, 0, 0, 16 + brands.length * 4], 'ftyp', major, [0, 0, 0, 0], brands.join(''));

describe('what a file really is', () => {
  it('knows the five kinds by their first bytes', () => {
    expect(sniffMimeType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMimeType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffMimeType(bytes('RIFF', [1, 2, 3, 4], 'WEBP'))).toBe('image/webp');
    expect(sniffMimeType(bytes('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffMimeType(ftyp('heic'))).toBe('image/heic');
    expect(sniffMimeType(ftyp('mif1', 'mif1', 'heic'))).toBe('image/heic');
  });

  it('refuses everything else, whatever it calls itself', () => {
    for (const head of [bytes('<html><script>'), bytes('GIF89a'), bytes('PK', [3, 4]), ftyp('avif', 'mif1'), ftyp('mif1', 'avif'), ftyp('isom'), Buffer.alloc(0)]) {
      expect(sniffMimeType(head)).toBeNull();
    }
  });
});

describe('what the routes accept', () => {
  const id = '00000000-0000-4000-8000-000000000001';

  it('wants exactly one target for a link, and a region inside the page', () => {
    expect(createLinkSchema.safeParse({ productId: id }).success).toBe(true);
    expect(createLinkSchema.safeParse({}).success).toBe(false);
    expect(createLinkSchema.safeParse({ productId: id, placeId: id }).success).toBe(false);
    expect(createLinkSchema.safeParse({ productId: id, region: { x: 0.5, y: 0, w: 0.5, h: 1 } }).success).toBe(true);
    expect(createLinkSchema.safeParse({ productId: id, region: { x: 0.6, y: 0, w: 0.5, h: 1 } }).success).toBe(false);
    expect(createLinkSchema.safeParse({ productId: id, region: { x: 0, y: 0, w: 0, h: 1 } }).success).toBe(false);
    expect(createLinkSchema.safeParse({ productId: id, isMain: true }).success).toBe(false);
  });

  it('wants a known kind and a short title', () => {
    expect(createEvidenceSchema.safeParse({ storageObjectId: id, kind: 'invoice', takenOn: '2026-03-01' }).success).toBe(true);
    expect(createEvidenceSchema.safeParse({ storageObjectId: id, kind: 'receipt' }).success).toBe(false);
    expect(createEvidenceSchema.safeParse({ storageObjectId: id, kind: 'photo', title: 'x'.repeat(201) }).success).toBe(false);
  });
});
