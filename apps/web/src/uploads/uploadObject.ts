// One file into object storage through the platform's objects API, as a
// resumable upload: the parts go straight to the URLs the API hands out, sent
// with XMLHttpRequest because only it reports how much has been sent.
import type { StorageObject, StorageObjectsClient } from '@marinoscar/platform-web/storage/headless';

import { api } from '../api';
import type { PreparedFile } from './preparePhoto';

export interface PutPartOptions {
  /** Set when the part goes to this API rather than to a signed storage URL. */
  headers: Record<string, string>;
  signal: AbortSignal;
  onProgress: (sentBytes: number) => void;
}
/** Sends one part and resolves to its ETag. Replaced in tests. */
export type PutPart = (url: string, body: Blob, options: PutPartOptions) => Promise<string>;

export const putPart: PutPart = (url, body, { headers, signal, onProgress }) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () => {
      const eTag = request.getResponseHeader('ETag');
      if (request.status >= 200 && request.status < 300 && eTag) resolve(eTag);
      else reject(new Error('The storage did not accept the file.'));
    };
    request.onerror = () => reject(new Error('The connection to storage failed.'));
    request.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.send(body);
  });

export interface UploadObjectOptions {
  signal: AbortSignal;
  onProgress: (percent: number) => void;
  putPart?: PutPart;
}

/** Uploads and completes; an upload that fails or is cancelled is abandoned, not left behind. */
export async function uploadObject(
  storage: StorageObjectsClient,
  file: PreparedFile,
  { signal, onProgress, putPart: put = putPart }: UploadObjectOptions,
): Promise<StorageObject> {
  signal.throwIfAborted();
  const { size } = file.blob;
  const upload = await storage.initUpload({ name: file.name, size, mimeType: file.mimeType });
  try {
    const parts: { partNumber: number; eTag: string }[] = [];
    const urls = new Map(upload.presignedUrls.map((part) => [part.partNumber, part.url]));
    for (let partNumber = 1; partNumber <= upload.totalParts; partNumber += 1) {
      signal.throwIfAborted();
      if (!urls.has(partNumber)) {
        const count = Math.min(10, upload.totalParts - partNumber + 1);
        const more = await storage.partUrls(upload.objectId, {
          partNumbers: Array.from({ length: count }, (_, index) => partNumber + index),
        });
        for (const part of more.presignedUrls) urls.set(part.partNumber, part.url);
      }
      const start = (partNumber - 1) * upload.partSize;
      const headers: Record<string, string> =
        upload.partUploadAuth === 'bearer'
          ? { Authorization: `Bearer ${api.getAccessToken() ?? ''}`, 'Content-Type': 'application/octet-stream' }
          : {};
      const eTag = await put(urls.get(partNumber)!, file.blob.slice(start, start + upload.partSize), {
        headers,
        signal,
        onProgress: (sent) => onProgress(Math.min(100, Math.round(((start + sent) / size) * 100))),
      });
      parts.push({ partNumber, eTag });
    }
    signal.throwIfAborted();
    const object = await storage.completeUpload(upload.objectId, { parts });
    onProgress(100);
    return object;
  } catch (error) {
    await storage.abortUpload(upload.objectId).catch(() => undefined);
    throw error;
  }
}
