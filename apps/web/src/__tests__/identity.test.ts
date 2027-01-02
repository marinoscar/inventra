import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { APP_NAME } from '@app/shared';

import { readIdentity, renderIndexHtml, renderManifest, SHELL_COLOR } from '../../vite.config';
import { BRAND } from '../theme';

// The page shell and the manifest come from identity.json, so a rename edits
// one file and the browser tab, the install prompt and the theme follow.
describe('the identity in the page shell', () => {
  it('renders the product name into <title> and the dark background into theme-color', () => {
    const html = renderIndexHtml('<meta name="theme-color" content="%APP_THEME_COLOR%" /><title>%APP_NAME%</title>', readIdentity());
    expect(html).toContain(`<title>${APP_NAME}</title>`);
    expect(html).toContain(`content="${SHELL_COLOR}"`);
  });

  it('names the app in the manifest', () => {
    const manifest = JSON.parse(renderManifest(readIdentity())) as { name: string; theme_color: string };
    expect(manifest.name).toBe(APP_NAME);
  });

  it('installs as a standalone app on the dark background, starting at /', () => {
    expect(SHELL_COLOR).toBe(BRAND.dark.background);
    expect(JSON.parse(renderManifest(readIdentity()))).toMatchObject({
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: SHELL_COLOR,
      background_color: SHELL_COLOR,
    });
  });

  it('ships every icon the manifest and the page name, at the size declared', () => {
    const publicDir = join(process.cwd(), 'public');
    const { icons } = JSON.parse(renderManifest(readIdentity())) as { icons: { src: string; sizes: string; purpose?: string }[] };
    const pngs = icons.filter((icon) => icon.src.endsWith('.png'));
    expect(pngs.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const { src, sizes } of [...pngs, { src: '/icons/apple-touch-icon.png', sizes: '180x180' }]) {
      const png = readFileSync(join(publicDir, src));
      // Width and height are the first two fields of the PNG's IHDR chunk.
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
    }
    expect(existsSync(join(publicDir, 'favicon.svg'))).toBe(true);
    expect(readFileSync(join(process.cwd(), 'index.html'), 'utf8')).toContain('href="/icons/apple-touch-icon.png"');
  });
});
