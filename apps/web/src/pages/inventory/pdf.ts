/// <reference types="vite/client" />
// The one place pdf.js is imported. The evidence page loads this module only
// when it shows a PDF, so no other screen downloads it. The legacy build also
// runs on older phones.
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Bundled by Vite as a same-origin `.js` file (`worker-src 'self'`).
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url';

GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfDocument {
  pages: number;
  /** Draws one page (from 1) `width` CSS pixels wide. */
  render: (page: number, canvas: HTMLCanvasElement, width: number) => Promise<void>;
  close: () => void;
}

export async function openPdf(url: string): Promise<PdfDocument> {
  // The whole file at once: a later range request would meet an expired link.
  const task = getDocument({ url, disableRange: true, disableStream: true });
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
