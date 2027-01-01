// Page 1 of a chosen PDF, drawn on the device and sent as the file's preview.
// The file is already kept: whatever goes wrong here, the upload stays saved and
// the PDF shows a document icon.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';
import type { StorageObjectsClient } from '@marinoscar/platform-web/storage/headless';

import { uploadObject, type PutPart } from './uploadObject';

/** How long the queue waits for a preview before calling the file saved without one. */
export const PREVIEW_TIMEOUT_MS = 30_000;

export interface PdfPreviewOptions {
  signal: AbortSignal;
  putPart?: PutPart;
  readyTimeoutMs: number;
  timeoutMs?: number;
}

async function send(
  api: PlatformApiClient,
  storage: StorageObjectsClient,
  evidenceId: string,
  file: File,
  { signal, putPart, readyTimeoutMs }: PdfPreviewOptions,
): Promise<void> {
  // Loaded here so that only a chosen PDF downloads pdf.js.
  const { drawFirstPage } = await import('../pages/inventory/pdf');
  const blob = await drawFirstPage(file);
  const page = { blob, name: 'page-1.jpg', mimeType: 'image/jpeg' };
  const { id } = await uploadObject(storage, page, { signal, putPart, onProgress: () => undefined });
  try {
    await storage.waitForReady(await storage.get(id), { timeoutMs: readyTimeoutMs });
    signal.throwIfAborted();
    await api.put(`/evidence/${encodeURIComponent(evidenceId)}/preview`, { storageObjectId: id });
  } catch (error) {
    // The API removes the upload when it takes it; otherwise it is removed here.
    await storage.remove(id).catch(() => undefined);
    throw error;
  }
}

/** Never throws, and never waits longer than `timeoutMs`. */
export async function sendPdfPreview(
  api: PlatformApiClient,
  storage: StorageObjectsClient,
  evidenceId: string,
  file: File,
  options: PdfPreviewOptions,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    send(api, storage, evidenceId, file, options).catch(() => undefined),
    new Promise<void>((resolve) => (timer = setTimeout(resolve, options.timeoutMs ?? PREVIEW_TIMEOUT_MS))),
  ]);
  clearTimeout(timer);
}
