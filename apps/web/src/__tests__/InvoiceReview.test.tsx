import { fireEvent, render, screen } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { Capture, DocumentInfo, DocumentLine } from '../pages/capture/api';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { capture, proposal } from './captureFixtures';
import { responses } from './propertiesFixtures';

const line = (over: Partial<DocumentLine> = {}): DocumentLine => ({
  photoId: 'ph1', page: 1, box: null, text: 'LED 4PK QTY 2', kind: 'item', amount: 18, unit: 'bulbs',
  reason: '2 packs of 4', warrantyUntil: null, likely: [], same: null, ...over,
});
const info: DocumentInfo = {
  seller: 'Northgate Hardware', orderNumber: null, invoiceNumber: 'NG-8830', purchasedOn: '2026-12-12', currency: 'USD', total: 43, returnBy: null,
  edited: [], sources: [], extras: [{ kind: 'tax', label: 'Tax', amount: 1 }], sum: 19, difference: 24, dateInFuture: false, purchaseId: null, recorded: null,
  owned: { drill: { assetId: 'a1', place: 'Attic' } },
};
const document_ = (over: Partial<Capture> = {}) =>
  capture({
    purpose: 'invoice', placeId: null, place: null, invoice: info,
    proposals: [
      proposal('p1', 1, 'LED bulb', { quantity: 8, line: line() }),
      proposal('p2', 2, 'Cordless drill', { productId: 'drill', quantity: 1, line: line({ amount: 24, unit: null, reason: null }) }),
    ],
    ...over,
  });

function show(first: Capture, answers: Record<string, unknown> = {}) {
  const host = createTestPlatformHost({ permissions: ['capture:use', 'inventory:write'], responses: { ...responses, 'GET /captures/c1': first, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/capture/c1']}>
        <Routes>
          <Route path="/capture/:id" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

it('shows the purchase, the count with its reason, no place, and asks about the one already here', async () => {
  const host = show(document_(), { 'PATCH /proposals/p2/line': document_() });
  expect(await screen.findByRole('heading', { level: 1, name: 'Receipt from Northgate Hardware' })).toBeInTheDocument();
  expect(screen.getByText('No place yet')).toBeInTheDocument();
  expect(screen.getByText('2 packs of 4')).toBeInTheDocument();
  expect(screen.getByText('Same as the one in Attic?')).toBeInTheDocument();
  expect(screen.getByLabelText('Order number')).toHaveValue('');
  expect(screen.getByText(/more than the total|less than the total/)).toBeInTheDocument();
  // Nothing is added while the question is open.
  expect(screen.getByRole('button', { name: 'Add 2 to inventory' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Yes, same one' }));
  expect(host.requests.find((request) => request.method === 'PATCH')!.body).toEqual({ same: true });
});

it('keeps the document and lets the purchase be typed when it could not be read', async () => {
  show(capture({ purpose: 'invoice', status: 'failed', failureCode: 'AI_DISABLED', proposals: [], invoice: { ...info, seller: null }, groups: [] }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Your document is kept' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save the purchase' })).toBeInTheDocument();
});

it('says what was found on the web on the line, and shows it when the line is opened', async () => {
  const web = {
    lookupId: 'l1', status: 'done' as const, reason: null, choices: [], choice: null,
    values: [{ field: 'brand', label: 'Brand', value: 'Acme', url: 'https://example.com/led', site: 'example.com', change: 'add' as const, current: null, ticked: true }],
  };
  show(document_({ proposals: [proposal('p1', 1, 'LED bulb', { line: line(), web }), proposal('p2', 2, 'Cordless drill', { line: line(), web: { ...web, status: 'waiting', values: [] } })] }));
  expect(await screen.findByText('1 found on the web')).toBeInTheDocument();
  expect(screen.getByText('Looking it up on the web')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'LED bulb' }));
  expect(screen.getByRole('checkbox', { name: 'Use Brand from the web' })).toBeChecked();
});
