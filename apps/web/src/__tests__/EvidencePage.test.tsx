import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';

import type { Evidence, EvidenceLink } from '../pictures/api';
import { EvidencePage } from '../pages/inventory/EvidencePage';
import { openPdf } from '../pages/inventory/pdf';
import { bulb, drill } from './itemFixtures';
import { evidence, picture } from './pictureFixtures';

// pdf.js needs a canvas and a worker; jsdom has neither.
vi.mock('../pages/inventory/pdf', () => ({ openPdf: vi.fn() }));
const opened = vi.mocked(openPdf);
const render_ = vi.fn(async () => {});

beforeEach(() => {
  opened.mockReset();
  render_.mockClear();
  opened.mockResolvedValue({ pages: 2, render: render_, close: () => {} });
});

const link = (id: string, over: Partial<EvidenceLink> = {}): EvidenceLink => ({
  id,
  productId: null,
  assetId: null,
  lotId: null,
  placeId: null,
  movementId: null,
  page: null,
  region: null,
  field: null,
  isMain: false,
  ...over,
});

const region = { x: 0.1, y: 0.5, w: 0.8, h: 0.1 };
const receipt = (over: Partial<Evidence> = {}): Evidence => ({
  id: 'e1',
  kind: 'invoice',
  title: 'Invented receipt',
  mimeType: 'application/pdf',
  createdAt: '2026-12-12T12:00:00.000Z',
  picture: null,
  links: [
    link('l-bulb', { productId: 'bulb', field: 'brand', page: 2, region }),
    link('l-drill', { productId: 'drill', page: 1 }),
  ],
  ...over,
});

const product = bulb({
  brand: 'Invented brand',
  facts: [
    {
      productId: 'bulb',
      assetId: null,
      lotId: null,
      field: 'brand',
      source: 'read',
      recordedBy: { id: 'u1', name: 'Person A' },
      recordedAt: '2026-12-12T12:00:00.000Z',
    },
  ],
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function open({
  file = receipt(),
  permissions = ['inventory:read', 'inventory:write'],
  answers = {} as Record<string, unknown>,
  path = '/evidence/e1',
} = {}) {
  const host = createTestPlatformHost({
    permissions,
    responses: {
      'GET /evidence/e1': file,
      'GET /evidence/e1/url': { url: 'https://files.example/e1?signed', expiresAt: '2027-01-01T00:05:00.000Z' },
      'GET /products/bulb': product,
      'GET /products/drill': drill(),
      ...answers,
    },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="evidence/:id" element={<EvidencePage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const calls = () => host.requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path}`);
  return { host, calls };
}

describe('EvidencePage', () => {
  it('opens a PDF at the page that proves the detail, with the region marked, and says how it is known', async () => {
    open();

    expect(await screen.findByRole('heading', { level: 1, name: 'Invented receipt' })).toBeInTheDocument();
    expect(screen.getByText(/Supports 2 items\./)).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Invented receipt, page 2' })).toBeInTheDocument();
    await waitFor(() => expect(render_).toHaveBeenCalledWith(2, expect.anything(), expect.any(Number)));
    const mark = await screen.findByTestId('region');
    expect(mark).toHaveStyle({ left: '10%', top: '50%', width: '80%', height: '10%' });

    const fact = await screen.findByRole('region', { name: 'This fact' });
    expect(await within(fact).findByText('Brand: Invented brand')).toBeInTheDocument();
    expect(within(fact).getByText('Read from this invoice, page 2')).toBeInTheDocument();
    expect(within(fact).getByText('Confirmed')).toBeInTheDocument();
    expect(within(fact).getByText('By Person A, Dec 12, 2026')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Remove' })).toHaveTextContent('1 fact would lose their source.');
  });

  it('turns to the page of another record, without the mark', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: /^Show Invented drill/ }));

    expect(await screen.findByRole('img', { name: 'Invented receipt, page 1' })).toBeInTheDocument();
    expect(screen.queryByTestId('region')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'This fact' })).not.toBeInTheDocument();
  });

  it('marks the region of a photo once the image has its size', async () => {
    open({
      file: receipt({
        kind: 'photo',
        mimeType: 'image/jpeg',
        picture: picture('e1', { width: null, height: null }),
        links: [link('l-bulb', { productId: 'bulb', field: 'brand', region })],
      }),
    });

    const image = await screen.findByRole('img', { name: 'Invented receipt' });
    expect(screen.queryByTestId('region')).not.toBeInTheDocument();
    Object.defineProperty(image, 'naturalWidth', { value: 800 });
    Object.defineProperty(image, 'naturalHeight', { value: 600 });
    fireEvent.load(image);

    expect(screen.getByTestId('region')).toHaveStyle({ top: '50%' });
    expect(opened).not.toHaveBeenCalled();
  });

  it('asks for a new link when one has expired', async () => {
    let signed = 0;
    opened.mockRejectedValueOnce(new Error('403'));
    open({ answers: { 'GET /evidence/e1/url': () => ({ url: `https://files.example/e1?n=${++signed}`, expiresAt: '' }) } });

    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();
    expect(opened.mock.calls.map(([url]) => url)).toEqual(['https://files.example/e1?n=1', 'https://files.example/e1?n=2']);
  });

  it('says a document could not be opened, and tries again', async () => {
    opened.mockRejectedValue(new Error('gone'));
    open();

    expect(await screen.findByText('This document could not be opened.')).toBeInTheDocument();
    opened.mockResolvedValue({ pages: 2, render: render_, close: () => {} });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();
  });

  it('waits for the preview of a HEIC photo, then shows it', async () => {
    let asked = 0;
    const heic = (over: Partial<Evidence>) => receipt({ kind: 'photo', mimeType: 'image/heic', links: [link('l-bulb', { productId: 'bulb' })], ...over });
    open({
      answers: {
        'GET /evidence/e1': () =>
          (asked += 1) === 1 ? heic({ previewState: 'pending' }) : heic({ previewState: 'ready', picture: picture('e1') }),
      },
    });

    expect(await screen.findByText('The preview is being made. It appears here in a moment.')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Invented receipt' }, { timeout: 5000 })).toHaveAttribute('src', picture('e1').urls['1920']);
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('says when the file is gone', async () => {
    open({
      answers: {
        'GET /evidence/e1': () => {
          throw createTestApiError(404, 'Evidence not found');
        },
      },
    });

    expect(await screen.findByText(/This file is not here/)).toBeInTheDocument();
  });

  it('removes a link without deleting the file', async () => {
    const { calls } = open({ answers: { 'DELETE /evidence/links/l-drill': {} } });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove link to Invented drill' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove this link?' });
    expect(dialog).toHaveTextContent('The file stays.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove link' }));

    await waitFor(() => expect(calls()).toEqual(['DELETE /evidence/links/l-drill']));
  });

  it('lists the details that lose their source before deleting the file', async () => {
    const { calls } = open({
      answers: {
        'DELETE /evidence/e1': () => {
          throw createTestApiError(409, 'In use', 'EVIDENCE_IN_USE', { facts: [{ field: 'brand', productId: 'bulb' }] });
        },
        'DELETE /evidence/e1?confirm=true': {},
      },
    });
    await screen.findByRole('button', { name: 'Show LED bulb, E26, warm white: Brand: Invented brand, page 2' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete file' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this file?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete file' }));

    expect(await within(dialog).findByText('LED bulb, E26, warm white: Brand: Invented brand')).toBeInTheDocument();
    expect(calls()).toEqual(['DELETE /evidence/e1']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete anyway' }));

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/inventory/products/bulb'));
    expect(calls()).toEqual(['DELETE /evidence/e1', 'DELETE /evidence/e1?confirm=true']);
  });

  it('links the file to another item found by name', async () => {
    const { calls } = open({
      answers: {
        'GET /inventory': { items: [{ productId: 'hose', assetId: null, name: 'Invented hose' }] },
        'POST /evidence/e1/links': {},
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Link to another item' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Invented hose' }));

    await waitFor(() => expect(calls()).toEqual(['POST /evidence/e1/links']));
  });

  it('offers a viewer no way to change anything', async () => {
    open({ permissions: ['inventory:read'] });
    await screen.findByRole('region', { name: 'Supports' });

    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    for (const name of ['Link to another item', 'Delete file', /^Remove link/]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});
