// Scanned pages (JBIG2, JPEG 2000) draw blank unless pdf.js is told where its
// decoders are and the build ships them.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { vi } from 'vitest';

import { PDF_DECODERS, pdfDecodersPlugin } from '../../build-config/pdf-decoders';
import { drawFirstPage, openPdf } from '../pages/inventory/pdf';

const getDocument = vi.hoisted(() => vi.fn((_options: unknown) => ({ promise: Promise.reject(new Error('stop')), destroy: async () => {} })));
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {}, getDocument }));
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url', () => ({ default: '/pdf.worker.js' }));

const emitted = () => {
  const files: Array<{ fileName: string; source: string }> = [];
  const generate = pdfDecodersPlugin().generateBundle as unknown as (this: { emitFile: (file: (typeof files)[number]) => void }) => void;
  generate.call({ emitFile: (file) => files.push(file) });
  return files;
};

describe('the decoders of scanned PDF pages', () => {
  it('are emitted under the names the pdf.js worker asks for', () => {
    const require = createRequire(join(process.cwd(), 'package.json'));
    const worker = readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
    for (const name of PDF_DECODERS) expect(worker).toContain(`"${name}"`);
    expect(emitted().map((file) => file.fileName.split('/')[1])).toEqual(PDF_DECODERS);
  });

  it('are named to pdf.js, without WebAssembly, for the viewer and for the preview', async () => {
    const folder = emitted()[0]!.fileName.split('/')[0];
    await expect(openPdf('https://files.example.test/a.pdf')).rejects.toThrow('stop');
    await expect(drawFirstPage({ arrayBuffer: async () => new ArrayBuffer(1) } as Blob)).rejects.toThrow('stop');
    expect(getDocument).toHaveBeenCalledTimes(2);
    for (const [options] of getDocument.mock.calls) {
      expect(options).toMatchObject({ wasmUrl: `/${folder}/`, useWasm: false });
    }
  });
});
