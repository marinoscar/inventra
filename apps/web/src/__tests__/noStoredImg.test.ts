import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// A stored picture or document is drawn by <Picture> alone, so that framing,
// states and expired links work the same everywhere.

const root = resolve(__dirname, '..');
const OWNER = 'pictures/Picture.tsx';

const sources = (readdirSync(root, { recursive: true }) as string[])
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('__tests__/'));

describe('stored pictures', () => {
  it('are drawn only by Picture', () => {
    const drawing = /<img[\s/>]|component=\{?["']img["']|new Image\(|createElement\(["']img["']|<CardMedia|<Avatar[^>]*\ssrc=/;
    expect(sources.filter((file) => drawing.test(readFileSync(resolve(root, file), 'utf8')))).toEqual([OWNER]);
  });
});
