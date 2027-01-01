/**
 * Decodes an HEIC photo (HEVC-coded HEIF, what iPhones write), which `sharp`'s
 * prebuilt libvips cannot read, with `libheif-js` (WebAssembly, LGPL-3.0, used
 * unmodified).
 *
 * The bytes are untrusted. Each decode runs in its own worker thread, so it
 * never blocks the API: the worker is terminated after a timeout and its memory
 * goes with it (the WebAssembly heap cannot pass 2 GB). One decodes at a time.
 * The size is read from the container and refused before any pixel is decoded.
 *
 * libheif applies the file's rotation and mirroring (`irot`, `imir`, which is
 * what a phone writes), so the pixels come out the right way up; the EXIF
 * orientation must not be applied on top.
 */
import { Worker } from 'node:worker_threads';

export const HEIC_DECODE_TIMEOUT_MS = 60_000;

export interface HeicPixels {
  /** RGB, three bytes a pixel, rows without padding. */
  data: Buffer;
  width: number;
  height: number;
}

/**
 * The worker's whole program, as source: the same under ts-jest and in the
 * compiled build, with no file to copy. It answers once and ends.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
(async () => {
  const lib = require(workerData.library);
  const images = new lib.HeifDecoder().decode(workerData.bytes);
  const image = images.find((each) => each.is_primary()) || images[0];
  if (!image) throw new Error('No picture in the file');
  const width = image.get_width();
  const height = image.get_height();
  if (!(width > 0 && height > 0)) throw new Error('The picture has no size');
  if (width * height > workerData.maxPixels) throw new Error('Input image exceeds pixel limit');
  const decoded = await lib.heif_js_decode_image2(
    image.handle,
    lib.heif_colorspace.heif_colorspace_RGB,
    lib.heif_chroma.heif_chroma_interleaved_RGB,
  );
  const plane = decoded && !decoded.code && decoded.channels.find((each) => each.id === lib.heif_channel.heif_channel_interleaved);
  if (!plane) throw new Error('The picture could not be decoded' + (decoded && decoded.message ? ': ' + decoded.message : ''));
  if (plane.width * plane.height > workerData.maxPixels) throw new Error('Input image exceeds pixel limit');
  // Copied out of the WebAssembly heap, without the padding at the end of each row.
  const row = plane.width * 3;
  const data = new Uint8Array(row * plane.height);
  for (let y = 0; y < plane.height; y += 1) data.set(plane.data.subarray(y * plane.stride, y * plane.stride + row), y * row);
  parentPort.postMessage({ data, width: plane.width, height: plane.height }, [data.buffer]);
})().catch((error) => parentPort.postMessage({ error: String((error && error.message) || error) }));
`;

/** One decode at a time: a large photo takes hundreds of megabytes while it lasts. */
let last: Promise<unknown> = Promise.resolve();

export function decodeHeic(bytes: Buffer, { maxPixels, timeoutMs = HEIC_DECODE_TIMEOUT_MS }: { maxPixels: number; timeoutMs?: number }): Promise<HeicPixels> {
  const next = last.then(() => inWorker(bytes, maxPixels, timeoutMs));
  last = next.catch(() => undefined);
  return next;
}

function inWorker(bytes: Buffer, maxPixels: number, timeoutMs: number): Promise<HeicPixels> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      // Resolved here: code given as source has no directory to resolve from.
      workerData: { library: require.resolve('libheif-js/wasm-bundle'), bytes: new Uint8Array(bytes), maxPixels },
      resourceLimits: { maxOldGenerationSizeMb: 256 },
      // libheif prints what it dislikes about a file: not into the API's log.
      stdout: true,
      stderr: true,
    });
    worker.stdout.resume();
    worker.stderr.resume();
    const end = (settle: () => void) => {
      clearTimeout(timer);
      void worker.terminate();
      settle();
    };
    const timer = setTimeout(() => end(() => reject(new Error(`HEIC decoding took more than ${timeoutMs} ms`))), timeoutMs);
    worker.once('message', (answer: { error?: string; data: Uint8Array; width: number; height: number }) =>
      end(() => {
        if (answer.error !== undefined) reject(new Error(answer.error));
        else resolve({ data: Buffer.from(answer.data.buffer), width: answer.width, height: answer.height });
      }),
    );
    worker.once('error', (error) => end(() => reject(error)));
    // After an answer this changes nothing: the promise is settled.
    worker.once('exit', (code) => end(() => reject(new Error(`HEIC decoding stopped (${code})`))));
  });
}
