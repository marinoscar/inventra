// pdf.js decodes JBIG2 and JPEG 2000, the usual pictures of a scanned page, in
// separate files that no import reaches: without them such a page draws blank.
// The plain JavaScript ones are served same-origin (dev) and emitted (build).
// They need no `'wasm-unsafe-eval'`, which the Content-Security-Policy does not
// give.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type { Plugin } from 'vite';

export const PDF_DECODERS = ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js'];

export function pdfDecodersPlugin(): Plugin {
  const packageFile = createRequire(join(process.cwd(), 'package.json')).resolve('pdfjs-dist/package.json');
  const { version } = JSON.parse(readFileSync(packageFile, 'utf8')) as { version: string };
  // The version is in the path: nginx lets a browser keep a `.js` file for a year.
  const folder = `pdfjs-${version}`;
  const source = (name: string) => readFileSync(join(dirname(packageFile), 'wasm', name), 'utf8');

  return {
    name: 'app-pdf-decoders',
    config: () => ({ define: { __PDF_DECODERS_URL__: JSON.stringify(`/${folder}/`) } }),
    configureServer(server) {
      server.middlewares.use(`/${folder}`, (req, res, next) => {
        const name = PDF_DECODERS.find((each) => req.url === `/${each}`);
        if (!name) return next();
        res.setHeader('Content-Type', 'text/javascript');
        res.end(source(name));
      });
    },
    generateBundle() {
      for (const name of PDF_DECODERS) this.emitFile({ type: 'asset', fileName: `${folder}/${name}`, source: source(name) });
    },
  };
}
