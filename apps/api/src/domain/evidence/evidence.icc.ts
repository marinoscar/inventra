/**
 * The colour profile of an HEIC photo (an iPhone's is Display P3). The decoded
 * pixels carry none, so it is put back for `sharp` to convert them to sRGB.
 * Pure: bytes in, bytes out.
 */
import { crc32, deflateSync } from 'node:zlib';

const MAX_PROFILE_BYTES = 1024 * 1024;

/** The ICC profile of the file's first `colr` box that holds one, or null. */
export function heicProfile(bytes: Buffer): Buffer | null {
  for (let at = bytes.indexOf('colr'); at >= 4; at = bytes.indexOf('colr', at + 4)) {
    const size = bytes.readUInt32BE(at - 4);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if ((type !== 'prof' && type !== 'rICC') || size < 12 + 128 || size > MAX_PROFILE_BYTES || at - 4 + size > bytes.length) continue;
    const profile = bytes.subarray(at + 8, at - 4 + size);
    if (profile.toString('latin1', 36, 40) === 'acsp') return profile;
  }
  return null;
}

/** A PNG with an `iCCP` chunk added after its header. */
export function withPngProfile(png: Buffer, profile: Buffer): Buffer {
  const data = Buffer.concat([Buffer.from('icc\0\0', 'latin1'), deflateSync(profile)]);
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write('iCCP', 4, 'latin1');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, data.length + 8)), data.length + 8);
  // 8 bytes of signature and 25 of IHDR.
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}
