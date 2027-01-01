import '@testing-library/jest-dom/vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError } from '@marinoscar/platform-web/testing';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, vi } from 'vitest';

import { useUploadQueue } from '../uploads/useUploadQueue';
import { invented, uploadHost } from './uploadFixtures';

const drawFirstPage = vi.hoisted(() => vi.fn());
vi.mock('../pages/inventory/pdf', () => ({ drawFirstPage }));

const pdfRecord = { id: 'e1', kind: 'other', mimeType: 'application/pdf', previewState: 'none', duplicate: false };

async function upload(responses: Record<string, unknown> = {}, file = invented('manual.pdf', 'application/pdf')) {
  const host = uploadHost({ 'POST /evidence': pdfRecord, 'PUT /evidence/e1/preview': {}, ...responses });
  const onSaved = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <PlatformHostProvider host={host}>{children}</PlatformHostProvider>
    </MemoryRouter>
  );
  const prepare = async (f: File) => ({ blob: f, name: f.name, mimeType: f.type });
  const hook = renderHook(() => useUploadQueue({ prepare, putPart: async () => '"etag"', onSaved }), { wrapper });
  act(() => hook.result.current.add([file]));
  await waitFor(() => expect(hook.result.current.items[0]!.status).toBe('saved'));
  expect(onSaved).toHaveBeenCalledOnce();
  const sent = (method: string, path: string) => host.requests.filter((r) => r.method === method && r.path === path);
  return { sent, file };
}

beforeEach(() => {
  drawFirstPage.mockReset().mockResolvedValue(new Blob(['invented page'], { type: 'image/jpeg' }));
});

describe('the preview of a chosen PDF', () => {
  it('is drawn from the file, uploaded, and handed to the evidence before it says saved', async () => {
    const { sent, file } = await upload();

    expect(drawFirstPage).toHaveBeenCalledWith(file);
    expect(sent('POST', '/storage/objects/upload/init')[1]!.body).toMatchObject({ mimeType: 'image/jpeg' });
    expect(sent('PUT', '/evidence/e1/preview').map((r) => r.body)).toEqual([{ storageObjectId: 'o2' }]);
  });

  it('never fails the upload when the page cannot be drawn', async () => {
    drawFirstPage.mockRejectedValue(new Error('a locked file'));
    const { sent } = await upload();

    expect(sent('PUT', '/evidence/e1/preview')).toHaveLength(0);
  });

  it('never fails the upload when the API refuses it, and removes what it sent', async () => {
    const { sent } = await upload({
      'PUT /evidence/e1/preview': () => {
        throw createTestApiError(400, 'No', 'EVIDENCE_PREVIEW_INVALID');
      },
    });

    expect(sent('DELETE', '/storage/objects/o2')).toHaveLength(1);
  });

  it('is not drawn for a photo, or for a PDF that has one', async () => {
    await upload({ 'POST /evidence': { ...pdfRecord, previewState: 'ready', duplicate: true } });
    await upload({ 'POST /evidence': { id: 'e1', kind: 'photo', mimeType: 'image/jpeg', previewState: 'pending' } }, invented('shelf.jpg'));

    expect(drawFirstPage).not.toHaveBeenCalled();
  });
});
