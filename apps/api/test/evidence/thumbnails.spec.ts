// A list of 50 items must load under 1.5 MB of pictures on a phone: 50 of the
// largest thumbnail there can be, made from the hardest pictures to compress.
import { randomBytes } from 'node:crypto';

import sharp from 'sharp';

import { renderPicture, THUMBNAIL_BUDGET_BYTES } from '../../src/domain/evidence/evidence.render';

const noise = (width: number, height: number) =>
  sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();

describe('thumbnails', () => {
  it('keep 50 list pictures under 1.5 MB, also for pure noise', async () => {
    expect(50 * THUMBNAIL_BUDGET_BYTES).toBeLessThan(1_500_000);
    // Square noise is the worst case: the most pixels at 320 and nothing to compress.
    for (const [width, height] of [[1200, 1200], [2560, 1920], [500, 2000]] as const) {
      const { files } = await renderPicture(await noise(width, height));
      const thumbnail = files.find((file) => file.sizes.includes(320))!;
      expect((await sharp(thumbnail.bytes).metadata()).format).toBe('webp');
      expect(thumbnail.bytes.length).toBeLessThanOrEqual(THUMBNAIL_BUDGET_BYTES);
    }
  });
});
