import { afterEach, vi } from 'vitest';

import { MAX_SIDE, fitSize, preparePhoto } from '../uploads/preparePhoto';
import { invented } from './uploadFixtures';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('preparePhoto', () => {
  it('shrinks to the longest side and never enlarges', () => {
    expect(fitSize(4000, 3000)).toEqual({ width: MAX_SIDE, height: 1920 });
    expect(fitSize(3000, 4000)).toEqual({ width: 1920, height: MAX_SIDE });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('draws a photo again, upright, as a JPEG', async () => {
    const decode = vi.fn().mockResolvedValue({ width: 4000, height: 3000, close: vi.fn() });
    vi.stubGlobal('createImageBitmap', decode);
    const context = { fillRect: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    const save = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['drawn'])));

    const prepared = await preparePhoto(invented('garage.png', 'image/png'));

    expect(decode).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, MAX_SIDE, 1920);
    expect(save).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
    expect(prepared).toMatchObject({ name: 'garage.jpg', mimeType: 'image/jpeg' });
  });

  it('sends the original when the browser cannot decode it, naming its type', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('unsupported')));
    const file = invented('shed.heic', '');
    expect(await preparePhoto(file)).toEqual({ blob: file, name: 'shed.heic', mimeType: 'image/heic' });
  });

  it('leaves a document as it is', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    const file = invented('manual.pdf', 'application/pdf');
    expect((await preparePhoto(file)).blob).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });
});
