// Gets a chosen file ready to send: a photo is turned the right way up, shrunk
// and saved again as JPEG. Drawing it again drops its location and camera data.
// A file the browser cannot decode (some HEIC) goes up as it is, and the API
// removes the location data (it never relies on the browser alone).
//
// Documents (PDF) go up untouched. A preview of page 1 is not made here: the
// API has no route that takes one yet. When it does, render it from the `File`
// that `onSaved` hands back (useUploadQueue).

/** The longest side of a stored photo, in pixels. */
export const MAX_SIDE = 2560;
/** JPEG quality of a stored photo. */
export const JPEG_QUALITY = 0.85;

export interface PreparedFile {
  blob: Blob;
  name: string;
  mimeType: string;
}

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
};

/** The file's type; by its extension when the browser names none (HEIC often). */
export function fileType(file: File): string {
  if (file.type) return file.type;
  return TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

/** Width and height that fit `MAX_SIDE`; a small photo is never enlarged. */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function redraw(file: File): Promise<Blob | null> {
  // `from-image` applies the EXIF orientation, so a sideways photo comes out upright.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, fitSize(bitmap.width, bitmap.height));
    const context = canvas.getContext('2d');
    if (!context) return null;
    // JPEG has no transparency: without this a transparent PNG turns black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  } finally {
    bitmap.close();
  }
}

export async function preparePhoto(file: File): Promise<PreparedFile> {
  const mimeType = fileType(file);
  if (mimeType.startsWith('image/')) {
    try {
      const blob = await redraw(file);
      if (blob) return { blob, name: `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`, mimeType: 'image/jpeg' };
    } catch {
      // The browser cannot decode it: send the original.
    }
  }
  return { blob: file, name: file.name || 'file', mimeType };
}
