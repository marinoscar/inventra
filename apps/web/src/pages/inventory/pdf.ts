/// <reference types="vite/client" />
// The one place pdf.js is imported. This module is loaded only when a PDF is
// shown (the evidence page) or chosen (the uploader), so nothing else downloads
// it. The legacy build also runs on older phones.
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Bundled by Vite as a same-origin `.js` file (`worker-src 'self'`).
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Where the scanned-page decoders are (build-config/pdf-decoders.ts). */
declare const __PDF_DECODERS_URL__: string;

// The JavaScript decoders: compiling WebAssembly is not allowed here.
const decoders = () => ({ wasmUrl: __PDF_DECODERS_URL__, useWasm: false });

export interface PdfDocument {
  pages: number;
  /** Draws one page (from 1) `width` CSS pixels wide. */
  render: (page: number, canvas: HTMLCanvasElement, width: number) => Promise<void>;
  close: () => void;
}

export async function openPdf(url: string): Promise<PdfDocument> {
  // The whole file at once: a later range request would meet an expired link.
  const task = getDocument({ url, disableRange: true, disableStream: true, ...decoders() });
  const file = await task.promise;
  let running: { cancel: () => void; promise: Promise<unknown> } | null = null;
  return {
    pages: file.numPages,
    render: async (number, canvas, width) => {
      const page = await file.getPage(number);
      const scale = (width / page.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale });
      // A canvas takes one drawing at a time.
      running?.cancel();
      await running?.promise.catch(() => undefined);
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      running = page.render({ canvas, viewport });
      await running.promise;
    },
    close: () => void task.destroy(),
  };
}

/** Page 1 as a JPEG, `longSide` pixels on its long side: the preview of a chosen PDF. */
export async function drawFirstPage(file: Blob, longSide = 1920): Promise<Blob> {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...decoders() });
  try {
    const page = await (await task.promise).getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: longSide / Math.max(width, height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    // `print` does not wait for animation frames, which a hidden tab never gets.
    await page.render({ canvas, viewport, intent: 'print' }).promise;
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!picture) throw new Error('The page could not be saved as a picture.');
    return picture;
  } finally {
    void task.destroy();
  }
}
