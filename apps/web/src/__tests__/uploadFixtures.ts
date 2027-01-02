// Invented files, a host that answers the upload routes, and part uploads a test finishes by hand.
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';

import type { PutPart, PutPartOptions } from '../uploads/uploadObject';

export const invented = (name: string, type = 'image/jpeg') => new File(['invented bytes'], name, { type });

export function uploadHost(responses: Record<string, unknown> = {}, permissions = ['inventory:write']) {
  let objects = 0;
  const ready = (id: string) => ({ id, status: 'ready' });
  const routes: Record<string, unknown> = {
    'GET /storage/status': { configured: true },
    'POST /storage/objects/upload/init': () => {
      objects += 1;
      return {
        objectId: `o${objects}`,
        uploadId: 'u',
        partSize: 5_242_880,
        totalParts: 1,
        presignedUrls: [{ partNumber: 1, url: `https://storage.example.test/o${objects}` }],
        partUploadAuth: 'none',
      };
    },
    'POST /evidence': { id: 'e1', kind: 'photo', mimeType: 'image/jpeg', duplicate: false },
    'POST /evidence/e1/links': {},
  };
  for (let n = 1; n <= 42; n += 1) {
    routes[`POST /storage/objects/o${n}/upload/complete`] = ready(`o${n}`);
    routes[`GET /storage/objects/o${n}`] = ready(`o${n}`);
    routes[`DELETE /storage/objects/o${n}/upload/abort`] = undefined;
    routes[`DELETE /storage/objects/o${n}`] = undefined;
  }
  return createTestPlatformHost({ permissions, responses: { ...routes, ...responses } });
}

export function controlledParts() {
  const calls: {
    body: Blob;
    signal: AbortSignal;
    progress: (sent: number) => void;
    finish: () => void;
    fail: () => void;
  }[] = [];
  const putPart: PutPart = (_url, body, { signal, onProgress }: PutPartOptions) =>
    new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
      calls.push({ body, signal, progress: onProgress, finish: () => resolve('"etag"'), fail: () => reject(new Error('offline')) });
    });
  return { calls, putPart };
}
