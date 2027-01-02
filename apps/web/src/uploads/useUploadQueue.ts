// The upload queue: three files at a time, each prepared on the device, sent to
// storage, recorded with `POST /api/evidence` and, when asked, linked to what
// it shows. "Saved" is set only after the API answered. The Capture flow uses
// this too. The API decides what is accepted; this only shows its answer.
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { StorageObjectNotReadyError, createStorageObjectsClient } from '@marinoscar/platform-web/storage/headless';
import { UNSAFE_NavigationContext as NavigationContext } from 'react-router-dom';

import { sendPdfPreview } from './pdfPreview';
import { fileType, preparePhoto, type PreparedFile } from './preparePhoto';
import { uploadObject, type PutPart } from './uploadObject';

export type EvidenceKind = 'photo' | 'invoice' | 'manual' | 'warranty' | 'other';
/** What a saved file is linked to. */
export type LinkTarget = { productId: string } | { assetId: string } | { lotId: string } | { placeId: string };
/** The parts of the API's `Evidence` the upload screens use. */
export interface Evidence {
  id: string;
  kind: EvidenceKind;
  mimeType: string;
  previewState?: 'pending' | 'ready' | 'failed' | 'none';
  duplicate?: boolean;
}

export type UploadStatus = 'waiting' | 'uploading' | 'saved' | 'failed';
export interface UploadItem {
  id: string;
  name: string;
  /** An object URL of the chosen image, or null (a document). */
  previewUrl: string | null;
  status: UploadStatus;
  /** Percent of the bytes sent; 100 while the API is still recording it. */
  progress: number;
  /** The record is being written, so it can no longer be cancelled. */
  recording: boolean;
  error?: string;
  evidence?: Evidence;
}

export interface UseUploadQueueOptions {
  kind?: EvidenceKind;
  /** The kind of a file that is not an image. */
  documentKind?: EvidenceKind;
  linkTo?: LinkTarget;
  /** Called once per saved file, with the file the person chose. */
  onSaved?: (evidence: Evidence, file: File) => void;
  /** The API answered 503: storage may not be set up. */
  onStorageUnavailable?: () => void;
  concurrency?: number;
  prepare?: (file: File) => Promise<PreparedFile>;
  putPart?: PutPart;
  /** How long to wait for storage to finish processing a file. */
  readyTimeoutMs?: number;
}

/** What the queue keeps per file and the screen does not need. A retry resumes from it. */
interface Job {
  file: File;
  prepared?: PreparedFile;
  objectId?: string;
  /**
   * The record may exist: asked for, and no answer that says otherwise. The
   * object then belongs to the API, so it is neither read nor deleted.
   */
  maybeRecorded?: boolean;
  evidence?: Evidence;
}

/** Whether the API cannot have taken over the uploaded object, so it is still ours to delete. */
const unrecorded = (job: Job) => Boolean(job.objectId) && !job.evidence && !job.maybeRecorded;

export const LEAVE_QUESTION = 'Some uploads are not saved. Leave and stop them?';

function failureText(error: unknown): string {
  if (error instanceof StorageObjectNotReadyError) return error.message;
  if (!isPlatformApiError(error)) return 'Check the connection and try again.';
  if (error.code === 'EVIDENCE_TYPE_NOT_ALLOWED' || error.status === 415) return 'This type of file is not accepted.';
  if (error.code === 'EVIDENCE_TOO_LARGE' || error.status === 413) return 'This file is too large.';
  if (error.status === 503) return 'Storage is not available.';
  return error.message;
}

/**
 * Asks before the page is left while something is unsaved: on reload and close,
 * and on in-app navigation. The app uses `BrowserRouter`, which has no blocker,
 * so the router's navigator is wrapped; the browser's Back button is not caught.
 */
function useLeaveGuard(unsaved: () => boolean) {
  const navigator = useContext(NavigationContext)?.navigator;
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    let restore = () => {};
    if (navigator) {
      const { push, replace, go } = navigator;
      const mayLeave = () => !unsaved() || window.confirm(LEAVE_QUESTION);
      navigator.push = (...args) => void (mayLeave() && push.apply(navigator, args));
      navigator.replace = (...args) => void (mayLeave() && replace.apply(navigator, args));
      navigator.go = (delta) => void (mayLeave() && go.call(navigator, delta));
      restore = () => Object.assign(navigator, { push, replace, go });
    }
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      restore();
    };
  }, [navigator, unsaved]);
}

let nextId = 0;

export function useUploadQueue(options: UseUploadQueueOptions = {}) {
  const { api } = usePlatformHost();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [items, setItems] = useState<UploadItem[]>([]);
  // The refs are the truth between renders: the queue runs outside them.
  const itemsRef = useRef<UploadItem[]>([]);
  const jobs = useRef(new Map<string, Job>());
  const running = useRef(new Map<string, AbortController>());

  const commit = useCallback((next: UploadItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);
  const patch = useCallback(
    (id: string, change: Partial<UploadItem>) => commit(itemsRef.current.map((item) => (item.id === id ? { ...item, ...change } : item))),
    [commit],
  );

  const run = useCallback(
    async (id: string, signal: AbortSignal) => {
      const job = jobs.current.get(id)!;
      const { kind = 'photo', documentKind = 'other', linkTo, prepare = preparePhoto, putPart, readyTimeoutMs = 60_000 } = optionsRef.current;
      const storage = createStorageObjectsClient(api);
      const discard = () => void (unrecorded(job) && storage.remove(job.objectId!).catch(() => undefined));
      const send = async () => {
        job.prepared ??= await prepare(job.file);
        signal.throwIfAborted();
        if (!job.objectId) {
          const uploaded = await uploadObject(storage, job.prepared, {
            signal,
            putPart,
            onProgress: (progress) => !signal.aborted && patch(id, { progress }),
          });
          job.objectId = uploaded.id;
          if (signal.aborted) discard();
        }
        signal.throwIfAborted();
        patch(id, { progress: 100 });
        // Processing (which removes location data) finishes before the record is
        // made. After a lost answer the object may no longer be ours to read.
        if (!job.maybeRecorded) await storage.waitForReady(await storage.get(job.objectId), { timeoutMs: readyTimeoutMs });
        signal.throwIfAborted();
        patch(id, { recording: true });
        const asked = job.maybeRecorded;
        job.maybeRecorded = true;
        try {
          job.evidence = await api.post<Evidence>('/evidence', {
            storageObjectId: job.objectId,
            kind: job.prepared.mimeType.startsWith('image/') ? kind : documentKind,
          });
        } catch (error) {
          // A refusal says nothing was recorded; a server or network failure does not.
          if (isPlatformApiError(error) && error.status < 500) job.maybeRecorded = false;
          // The object is gone: removed as a copy of a stored file. Send it again.
          if (asked && isPlatformApiError(error) && error.status === 404) {
            job.objectId = undefined;
            patch(id, { recording: false, progress: 0 });
            return send();
          }
          throw error;
        }
      };
      try {
        if (!job.evidence) await send();
        if (linkTo) {
          patch(id, { recording: true });
          await api.post(`/evidence/${job.evidence!.id}/links`, linkTo);
        }
        const recorded = job.evidence!;
        // Only a PDF chosen here has a page this browser can draw.
        if (recorded.mimeType === 'application/pdf' && recorded.previewState === 'none') {
          patch(id, { recording: true });
          await sendPdfPreview(api, storage, recorded.id, job.file, { signal, putPart, readyTimeoutMs });
        }
        if (signal.aborted) return;
        patch(id, { status: 'saved', recording: false, evidence: job.evidence });
        optionsRef.current.onSaved?.(job.evidence!, job.file);
      } catch (error) {
        if (signal.aborted) return;
        // A file storage could not process is sent again on retry.
        if (error instanceof StorageObjectNotReadyError && error.status === 'failed') {
          discard();
          job.objectId = undefined;
        }
        patch(id, { status: 'failed', recording: false, error: failureText(error) });
        if (isPlatformApiError(error) && error.status === 503) optionsRef.current.onStorageUnavailable?.();
      }
    },
    [api, patch],
  );

  const pump = useCallback(() => {
    const limit = optionsRef.current.concurrency ?? 3;
    for (const item of itemsRef.current) {
      if (running.current.size >= limit) return;
      if (item.status !== 'waiting') continue;
      const controller = new AbortController();
      running.current.set(item.id, controller);
      patch(item.id, { status: 'uploading', progress: 0, error: undefined });
      void run(item.id, controller.signal).finally(() => {
        // A cancelled upload has already given up its place.
        if (running.current.delete(item.id)) pump();
      });
    }
  }, [patch, run]);

  /** Queues the files; answers the ids their `items` have. */
  const add = useCallback(
    (files: Iterable<File>) => {
      const added = Array.from(files, (file): UploadItem => {
        const id = `upload-${(nextId += 1)}`;
        jobs.current.set(id, { file });
        const isImage = fileType(file).startsWith('image/');
        return {
          id,
          name: file.name,
          previewUrl: isImage && URL.createObjectURL ? URL.createObjectURL(file) : null,
          status: 'waiting',
          progress: 0,
          recording: false,
        };
      });
      commit([...itemsRef.current, ...added]);
      pump();
      return added.map((item) => item.id);
    },
    [commit, pump],
  );

  const retry = useCallback(
    (id: string) => {
      patch(id, { status: 'waiting', progress: 0, error: undefined });
      pump();
    },
    [patch, pump],
  );

  const drop = useCallback(
    (ids: string[]) => {
      const storage = createStorageObjectsClient(api);
      for (const item of itemsRef.current.filter((entry) => ids.includes(entry.id))) {
        const job = jobs.current.get(item.id);
        running.current.get(item.id)?.abort();
        running.current.delete(item.id);
        jobs.current.delete(item.id);
        if (job && unrecorded(job)) void storage.remove(job.objectId!).catch(() => undefined);
        if (item.previewUrl) URL.revokeObjectURL?.(item.previewUrl);
      }
      commit(itemsRef.current.filter((item) => !ids.includes(item.id)));
      pump();
    },
    [api, commit, pump],
  );

  const cancellable = (item: UploadItem) => item.status !== 'saved' && !item.recording;
  /** Stops and removes one file. A saved one, or one being recorded, stays. */
  const cancel = useCallback((id: string) => drop(itemsRef.current.filter((item) => item.id === id && cancellable(item)).map((item) => item.id)), [drop]);
  const cancelAll = useCallback(() => drop(itemsRef.current.filter(cancellable).map((item) => item.id)), [drop]);

  const unsaved = useCallback(() => itemsRef.current.some((item) => item.status !== 'saved'), []);
  useLeaveGuard(unsaved);

  // Leaving stops what is still being sent, deletes what was uploaded and never
  // recorded, and frees the previews.
  const apiRef = useRef(api);
  apiRef.current = api;
  useEffect(
    () => () => {
      for (const controller of running.current.values()) controller.abort();
      running.current.clear();
      const storage = createStorageObjectsClient(apiRef.current);
      for (const job of jobs.current.values()) if (unrecorded(job)) void storage.remove(job.objectId!).catch(() => undefined);
      for (const item of itemsRef.current) if (item.previewUrl) URL.revokeObjectURL?.(item.previewUrl);
    },
    [],
  );

  /** Takes a file off the list, saved or not. What was recorded stays recorded. */
  const remove = useCallback((id: string) => drop([id]), [drop]);
  const clear = useCallback(() => drop(itemsRef.current.map((item) => item.id)), [drop]);

  return { items, add, retry, cancel, cancelAll, remove, clear, unsaved };
}
