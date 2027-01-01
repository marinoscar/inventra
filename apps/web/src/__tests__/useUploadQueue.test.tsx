import '@testing-library/jest-dom/vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError } from '@marinoscar/platform-web/testing';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, vi } from 'vitest';

import { useUploadQueue, type UseUploadQueueOptions } from '../uploads/useUploadQueue';
import { controlledParts, invented, uploadHost } from './uploadFixtures';

function setup(options: UseUploadQueueOptions = {}, responses: Record<string, unknown> = {}) {
  const host = uploadHost(responses);
  const parts = controlledParts();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <PlatformHostProvider host={host}>{children}</PlatformHostProvider>
    </MemoryRouter>
  );
  const prepare = async (file: File) => ({ blob: file, name: file.name, mimeType: file.type });
  const hook = renderHook(() => ({ queue: useUploadQueue({ prepare, putPart: parts.putPart, ...options }), navigate: useNavigate() }), {
    wrapper,
  });
  const queue = () => hook.result.current.queue;
  const statuses = () => queue().items.map((item) => item.status);
  const sent = (method: string, path: string) => host.requests.filter((r) => r.method === method && r.path === path);
  return { host, parts, hook, queue, statuses, sent };
}

const files = (count: number) => Array.from({ length: count }, (_, i) => invented(`shelf-${i + 1}.jpg`));

afterEach(() => vi.restoreAllMocks());

describe('useUploadQueue', () => {
  it('sends three at a time and saves all ten', async () => {
    const { parts, queue, statuses, sent } = setup();
    act(() => queue().add(files(10)));

    await waitFor(() => expect(parts.calls).toHaveLength(3));
    expect(statuses().filter((s) => s === 'uploading')).toHaveLength(3);
    expect(statuses().filter((s) => s === 'waiting')).toHaveLength(7);

    for (let done = 0; done < 10; done += 1) {
      await waitFor(() => expect(parts.calls.length).toBeGreaterThan(done));
      await act(async () => parts.calls[done].finish());
      expect(statuses().filter((s) => s === 'uploading').length).toBeLessThanOrEqual(3);
    }
    await waitFor(() => expect(statuses()).toEqual(Array(10).fill('saved')));
    expect(sent('POST', '/evidence')).toHaveLength(10);
    expect(sent('POST', '/evidence')[0].body).toMatchObject({ kind: 'photo' });
  });

  it('shows the percent sent and says saved only after the API answered', async () => {
    let answer!: (value: unknown) => void;
    const onSaved = vi.fn();
    const { parts, queue, statuses } = setup({ onSaved }, { 'POST /evidence': () => new Promise((resolve) => (answer = resolve)) });
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));

    act(() => parts.calls[0].progress(parts.calls[0].body.size / 2));
    expect(queue().items[0].progress).toBe(50);

    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(queue().items[0].recording).toBe(true));
    expect(statuses()).toEqual(['uploading']);
    expect(onSaved).not.toHaveBeenCalled();

    await act(async () => answer({ id: 'e1', kind: 'photo', mimeType: 'image/jpeg', duplicate: false }));
    await waitFor(() => expect(statuses()).toEqual(['saved']));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }), expect.any(File));
  });

  it('never counts a failure as saved, and a retry sends it again', async () => {
    const { parts, queue, statuses, sent } = setup();
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].fail());

    await waitFor(() => expect(statuses()).toEqual(['failed']));
    expect(queue().items[0].error).toBe('Check the connection and try again.');
    expect(sent('POST', '/evidence')).toHaveLength(0);
    expect(sent('DELETE', '/storage/objects/o1/upload/abort')).toHaveLength(1);

    act(() => queue().retry(queue().items[0].id));
    await waitFor(() => expect(parts.calls).toHaveLength(2));
    await act(async () => parts.calls[1].finish());
    await waitFor(() => expect(statuses()).toEqual(['saved']));
  });

  it('retries only the record when the file is already in storage', async () => {
    let attempts = 0;
    const { parts, queue, statuses, sent } = setup(
      {},
      {
        'POST /evidence': () => {
          attempts += 1;
          if (attempts === 1) throw createTestApiError(400, 'Too big', 'EVIDENCE_TOO_LARGE');
          return { id: 'e1', kind: 'photo', mimeType: 'image/jpeg', duplicate: false };
        },
      },
    );
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(statuses()).toEqual(['failed']));
    expect(queue().items[0].error).toBe('This file is too large.');

    act(() => queue().retry(queue().items[0].id));
    await waitFor(() => expect(statuses()).toEqual(['saved']));
    expect(parts.calls).toHaveLength(1);
    expect(sent('POST', '/storage/objects/upload/init')).toHaveLength(1);
  });

  it('asks again without reading the object when the answer to the record was lost', async () => {
    let attempts = 0;
    let reads = 0;
    const { parts, queue, statuses, sent } = setup(
      {},
      {
        // Once recorded, the object is no longer the uploader's to read.
        'GET /storage/objects/o1': () => {
          reads += 1;
          if (attempts > 0) throw createTestApiError(403, 'Not yours');
          return { id: 'o1', status: 'ready' };
        },
        'POST /evidence': () => {
          attempts += 1;
          if (attempts === 1) throw new Error('offline');
          return { id: 'e1', kind: 'photo', mimeType: 'image/jpeg', duplicate: true };
        },
      },
    );
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(statuses()).toEqual(['failed']));
    const readsBefore = reads;

    act(() => queue().retry(queue().items[0].id));
    await waitFor(() => expect(statuses()).toEqual(['saved']));
    expect(reads).toBe(readsBefore);
    expect(sent('POST', '/evidence')).toHaveLength(2);
    expect(parts.calls).toHaveLength(1);
  });

  it('sends the file again when the object was removed as a copy', async () => {
    let attempts = 0;
    const { parts, queue, statuses, sent } = setup(
      {},
      {
        'POST /evidence': () => {
          attempts += 1;
          if (attempts === 1) throw createTestApiError(502, 'Bad gateway');
          if (attempts === 2) throw createTestApiError(404, 'File not found');
          return { id: 'e1', kind: 'photo', mimeType: 'image/jpeg', duplicate: true };
        },
      },
    );
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(statuses()).toEqual(['failed']));

    act(() => queue().retry(queue().items[0].id));
    await waitFor(() => expect(parts.calls).toHaveLength(2));
    await act(async () => parts.calls[1].finish());
    await waitFor(() => expect(statuses()).toEqual(['saved']));
    expect(sent('POST', '/evidence').map((r) => (r.body as { storageObjectId: string }).storageObjectId)).toEqual(['o1', 'o1', 'o2']);
  });

  it.each([
    ['removes an uploaded file that was refused', () => createTestApiError(400, 'No', 'EVIDENCE_TYPE_NOT_ALLOWED'), 1],
    ['keeps one that may be recorded', () => createTestApiError(500, 'Something went wrong'), 0],
  ])('on leaving, %s', async (_name, failure, removals) => {
    const { parts, queue, statuses, sent, hook } = setup(
      {},
      {
        'POST /evidence': () => {
          throw failure();
        },
      },
    );
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(statuses()).toEqual(['failed']));

    hook.unmount();
    expect(sent('DELETE', '/storage/objects/o1')).toHaveLength(removals);
  });

  it('links what it saved, and is not saved until the link is made', async () => {
    let linked = false;
    const { parts, queue, statuses, sent } = setup(
      { linkTo: { placeId: 'p1' } },
      {
        'POST /evidence/e1/links': () => {
          if (!linked) {
            linked = true;
            throw createTestApiError(500, 'Something went wrong');
          }
          return {};
        },
      },
    );
    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(statuses()).toEqual(['failed']));

    act(() => queue().retry(queue().items[0].id));
    await waitFor(() => expect(statuses()).toEqual(['saved']));
    expect(sent('POST', '/evidence')).toHaveLength(1);
    expect(sent('POST', '/evidence/e1/links')[1].body).toEqual({ placeId: 'p1' });
  });

  it('cancels one and lets the next start, then cancels all', async () => {
    const { parts, queue, statuses, sent } = setup();
    act(() => queue().add(files(5)));
    await waitFor(() => expect(parts.calls).toHaveLength(3));

    act(() => queue().cancel(queue().items[0].id));
    await waitFor(() => expect(parts.calls).toHaveLength(4));
    expect(parts.calls[0].signal.aborted).toBe(true);
    expect(statuses()).toEqual(['uploading', 'uploading', 'uploading', 'waiting']);

    await act(async () => queue().cancelAll());
    expect(queue().items).toEqual([]);
    expect(parts.calls.every((call) => call.signal.aborted)).toBe(true);
    expect(parts.calls).toHaveLength(4);
    expect(sent('POST', '/evidence')).toHaveLength(0);
    await waitFor(() => expect(sent('DELETE', '/storage/objects/o1/upload/abort')).toHaveLength(1));
  });

  it('asks before the page is left while something is not saved', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { parts, queue, statuses, hook } = setup();
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);

    act(() => queue().add(files(1)));
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    expect(unload()).toBe(true);
    act(() => void hook.result.current.navigate('/elsewhere'));
    expect(confirm).toHaveBeenCalledTimes(1);

    await act(async () => parts.calls[0].finish());
    await waitFor(() => expect(statuses()).toEqual(['saved']));
    expect(unload()).toBe(false);
    act(() => void hook.result.current.navigate('/elsewhere'));
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
