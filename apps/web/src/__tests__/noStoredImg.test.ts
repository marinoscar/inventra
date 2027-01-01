import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// A stored picture or document is drawn by <Picture> alone, so that framing,
// states and expired links work the same everywhere.

const root = resolve(__dirname, '..');
const OWNER = 'pictures/Picture.tsx';
// Shows a file still on the device (an object URL) while it uploads, never a stored one.
const LOCAL_PREVIEW = 'uploads/PhotoUploader.tsx';

const sources = (readdirSync(root, { recursive: true }) as string[])
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('__tests__/'));

describe('stored pictures', () => {
  it('are drawn only by Picture', () => {
    const drawing = /<img[\s/>]|component=\{?["']img["']|new Image\(|createElement\(["']img["']|<CardMedia|<Avatar[^>]*\ssrc=/;
    const drawers = sources.filter((file) => drawing.test(readFileSync(resolve(root, file), 'utf8')));
    expect(drawers.sort()).toEqual([OWNER, LOCAL_PREVIEW]);
    // The exception holds only while it draws the local preview and nothing signed.
    const uploader = readFileSync(resolve(root, LOCAL_PREVIEW), 'utf8');
    expect(uploader.match(/component="img" src=\{[^}]+\}/g)).toEqual(['component="img" src={item.previewUrl}']);
  });
});
