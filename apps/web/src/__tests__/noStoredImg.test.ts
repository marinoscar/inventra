import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// A stored picture or document is drawn by <Picture> alone, so that framing,
// states and expired links work the same everywhere.

const root = resolve(__dirname, '..');
const OWNER = 'pictures/Picture.tsx';
// Each shows a file still on the device (an object URL), never a stored one:
// while it uploads, and beside a search by picture.
const LOCAL_PREVIEWS: Record<string, string> = {
  'uploads/PhotoUploader.tsx': 'component="img" src={item.previewUrl}',
  'pages/inventory/PhotoFind.tsx': 'component="img" src={uploaded.preview}',
};

const sources = (readdirSync(root, { recursive: true }) as string[])
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('__tests__/'));

describe('stored pictures', () => {
  it('are drawn only by Picture', () => {
    const drawing = /<img[\s/>]|component=\{?["']img["']|new Image\(|createElement\(["']img["']|<CardMedia|<Avatar[^>]*\ssrc=/;
    const drawers = sources.filter((file) => drawing.test(readFileSync(resolve(root, file), 'utf8')));
    expect(drawers.sort()).toEqual([OWNER, ...Object.keys(LOCAL_PREVIEWS)].sort());
    // An exception holds only while it draws the local preview and nothing signed.
    for (const [file, preview] of Object.entries(LOCAL_PREVIEWS)) {
      expect(readFileSync(resolve(root, file), 'utf8').match(/component="img" src=\{[^}]+\}/g)).toEqual([preview]);
    }
  });
});
