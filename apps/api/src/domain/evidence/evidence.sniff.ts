/** What a file really is, from its first bytes. The name and the declared type are not trusted. */
export type EvidenceMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'application/pdf';

export const EVIDENCE_MIME_TYPES: readonly EvidenceMimeType[] = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

/** The most bytes `sniffMimeType` looks at. */
export const SNIFF_BYTES = 256;

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']);

const startsWith = (head: Buffer, bytes: readonly number[]) => bytes.every((byte, index) => head[index] === byte);
const text = (head: Buffer, from: number, to: number) => head.subarray(from, to).toString('latin1');

/** An ISO media file whose brands say HEIC (and not AVIF, which shares the generic `mif1`). */
function isHeic(head: Buffer): boolean {
  if (head.length < 12 || text(head, 4, 8) !== 'ftyp') return false;
  const major = text(head, 8, 12);
  if (HEIC_BRANDS.has(major)) return true;
  if (major !== 'mif1' && major !== 'msf1') return false;
  const end = Math.min(head.readUInt32BE(0), head.length);
  for (let at = 16; at + 4 <= end; at += 4) {
    if (HEIC_BRANDS.has(text(head, at, at + 4))) return true;
  }
  return false;
}

export function sniffMimeType(head: Buffer): EvidenceMimeType | null {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (text(head, 0, 4) === 'RIFF' && text(head, 8, 12) === 'WEBP') return 'image/webp';
  if (text(head, 0, 5) === '%PDF-') return 'application/pdf';
  return isHeic(head) ? 'image/heic' : null;
}
