/**
 * Removes where a photo was taken from its bytes, without decoding or
 * re-encoding it: the pixels are never touched. It works on the container's
 * bytes, so it also covers what `sharp` cannot read (HEIC).
 *
 * - EXIF (JPEG, WebP, PNG, HEIC, and images appended after a JPEG): every GPS
 *   directory is emptied and its values zeroed, in place.
 * - XMP: GPS properties are blanked with spaces, in place.
 * - PNG text chunks that hold a compressed copy of either are dropped.
 */
import { crc32, inflateSync } from 'node:zlib';

const TYPE_BYTES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const GPS_IFD_TAG = 0x8825;
/** The tags of a GPS directory are 0x0000 to 0x001f. */
const LAST_GPS_TAG = 0x1f;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const TIFF_HEADERS = [Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.from([0x4d, 0x4d, 0x00, 0x2a])];

/** Empties the GPS directory of the TIFF structure starting at `base`. True when something was there. */
function clearGps(bytes: Buffer, base: number, little: boolean): boolean {
  const end = bytes.length;
  const u16 = (at: number) => (little ? bytes.readUInt16LE(at) : bytes.readUInt16BE(at));
  const u32 = (at: number) => (little ? bytes.readUInt32LE(at) : bytes.readUInt32BE(at));
  const writeU16 = (value: number, at: number) => (little ? bytes.writeUInt16LE(value, at) : bytes.writeUInt16BE(value, at));
  const entriesAt = (ifd: number): number | null => {
    if (ifd < 8 || base + ifd + 2 > end) return null;
    const count = u16(base + ifd);
    return base + ifd + 2 + count * 12 <= end ? count : null;
  };

  let cleared = false;
  const seen = new Set<number>();
  let ifd = base + 8 <= end ? u32(base + 4) : 0;
  // The first directory, then the ones it chains to (the thumbnail's).
  while (ifd && !seen.has(ifd) && seen.size < 4) {
    seen.add(ifd);
    const count = entriesAt(ifd);
    if (count === null || count > 1000) break;
    for (let index = 0; index < count; index += 1) {
      const entry = base + ifd + 2 + index * 12;
      const type = u16(entry + 2);
      if (u16(entry) !== GPS_IFD_TAG || (type !== 4 && type !== 13) || u32(entry + 4) !== 1) continue;
      const gps = u32(entry + 8);
      const size = entriesAt(gps);
      if (!size || size > 64) continue;
      const entries = Array.from({ length: size }, (_, i) => base + gps + 2 + i * 12);
      if (entries.some((at) => u16(at) > LAST_GPS_TAG || !TYPE_BYTES[u16(at + 2)])) continue;
      for (const at of entries) {
        const length = TYPE_BYTES[u16(at + 2)]! * u32(at + 4);
        const value = base + u32(at + 8);
        if (length > 4 && value + length <= end) bytes.fill(0, value, value + length);
        bytes.fill(0, at, at + 12);
      }
      writeU16(0, base + gps);
      cleared = true;
    }
    const next = base + ifd + 2 + count * 12;
    ifd = next + 4 <= end ? u32(next) : 0;
  }
  return cleared;
}

function clearExif(bytes: Buffer): boolean {
  let cleared = false;
  for (const [order, header] of TIFF_HEADERS.entries()) {
    for (let at = bytes.indexOf(header); at !== -1; at = bytes.indexOf(header, at + 1)) {
      if (clearGps(bytes, at, order === 0)) cleared = true;
    }
  }
  return cleared;
}

const XMP_ATTRIBUTE = /\b[A-Za-z][\w-]{0,30}:(?:GPS|Gps)\w{0,40}\s*=\s*(?:"[^"<>]{0,200}"|'[^'<>]{0,200}')/g;
const XMP_ELEMENT = /<([A-Za-z][\w-]{0,30}:(?:GPS|Gps)\w{0,40})(?:\s[^<>]{0,200})?>[\s\S]{0,1000}?<\/\1>/g;
const XMP_HINT = /:(?:GPS|Gps)/;

function clearXmp(bytes: Buffer): boolean {
  if (bytes.indexOf(':GPS') === -1 && bytes.indexOf(':Gps') === -1) return false;
  const text = bytes.toString('latin1');
  let cleared = false;
  for (const pattern of [XMP_ELEMENT, XMP_ATTRIBUTE]) {
    for (const match of text.matchAll(pattern)) {
      bytes.fill(0x20, match.index, match.index + match[0].length);
      cleared = true;
    }
  }
  return cleared;
}

/** Whether a PNG text chunk carries metadata that the in-place passes cannot see into. */
function hidesLocation(type: string, data: Buffer): boolean {
  const end = data.indexOf(0);
  const keyword = data.toString('latin1', 0, Math.max(end, 0));
  if (keyword.startsWith('Raw profile type')) return true;
  let packed: Buffer | null = null;
  if (type === 'zTXt' && end >= 0) packed = data.subarray(end + 2);
  if (type === 'iTXt' && end >= 0 && data[end + 1] === 1) {
    const language = data.indexOf(0, end + 3);
    const translated = language < 0 ? -1 : data.indexOf(0, language + 1);
    if (translated >= 0) packed = data.subarray(translated + 1);
  }
  if (!packed) return false;
  try {
    return XMP_HINT.test(inflateSync(packed, { maxOutputLength: 8 * 1024 * 1024 }).toString('latin1'));
  } catch {
    // What cannot be opened cannot be vouched for.
    return true;
  }
}

/** Drops the PNG chunks that hide metadata, and gives the ones edited in place a right checksum. */
function tidyPng(bytes: Buffer): { bytes: Buffer; dropped: boolean } {
  const parts: Buffer[] = [bytes.subarray(0, 8)];
  let dropped = false;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const next = at + 12 + length;
    if (next > bytes.length) break;
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (['tEXt', 'zTXt', 'iTXt'].includes(type) && hidesLocation(type, bytes.subarray(at + 8, next - 4))) {
      dropped = true;
    } else {
      bytes.writeUInt32BE(crc32(bytes.subarray(at + 4, next - 4)), next - 4);
      parts.push(bytes.subarray(at, next));
    }
    at = next;
  }
  parts.push(bytes.subarray(at));
  return { bytes: Buffer.concat(parts), dropped };
}

/** The bytes without location data, or null when there was none to remove. */
export function removeLocation(input: Buffer): Buffer | null {
  const bytes = Buffer.from(input);
  const exif = clearExif(bytes);
  const xmp = clearXmp(bytes);
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    const png = tidyPng(bytes);
    // Checksums are only rewritten when something else was: a file is never changed for nothing.
    return exif || xmp || png.dropped ? png.bytes : null;
  }
  return exif || xmp ? bytes : null;
}
