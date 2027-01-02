import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { ItemPage } from '../pages/inventory/ItemPage';
import { returnWords, type Purchase } from '../pages/inventory/purchaseApi';
import { bulb } from './itemFixtures';

const purchase = (over: Partial<Purchase> = {}): Purchase => ({
  id: 'p1',
  seller: 'Parcel Lane',
  orderNumber: 'PL-5531',
  invoiceNumber: null,
  purchasedOn: '2026-12-12',
  currency: 'USD',
  total: null,
  returnBy: null,
  returnByBasis: null,
  returnDays: null,
  createdAt: '2026-12-12T12:00:00.000Z',
  lines: [{ id: 'n1', description: null, quantity: 4, unitPrice: 2.99, warrantyUntil: null, assetId: null, lotId: 'l1', productId: 'bulb' }],
  documents: [{ evidenceId: 'e1', kind: 'invoice', title: null }],
  ...over,
});

function open(items: Purchase[]) {
  const host = createTestPlatformHost({
    permissions: ['inventory:read', 'inventory:write'],
    responses: {
      'GET /products/bulb': bulb(),
      'GET /purchases': { items },
      'GET /movements': { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 },
      'POST /purchases': purchase(),
    },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/inventory/products/bulb']}>
        <Routes>
          <Route path="inventory/products/:id" element={<ItemPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

describe('where an item came from', () => {
  it('shows seller, date, price, numbers and the document', async () => {
    open([purchase()]);
    const card = await screen.findByRole('region', { name: 'Where it came from' });
    for (const text of ['Parcel Lane', 'Dec 12, 2026', '$11.96', 'PL-5531']) expect(await within(card).findByText(text)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Open invoice' })).toBeInTheDocument();
  });

  it('lists several purchases, each in a line', async () => {
    open([purchase(), purchase({ id: 'p2', seller: 'Northgate Hardware', orderNumber: null, invoiceNumber: '76-0087', purchasedOn: '2026-08-03', documents: [] })]);
    const card = await screen.findByRole('region', { name: 'Where they came from' });
    expect(within(card).getByText(/4 on .*Dec 12.*\$11\.96\. Order PL-5531/)).toBeInTheDocument();
    expect(within(card).getByText(/Invoice 76-0087/)).toBeInTheDocument();
  });

  it('records one when there is none', async () => {
    const host = open([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add purchase' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Seller'), { target: { value: 'Parcel Lane' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(host.requests.find((request) => request.method === 'POST')?.body).toMatchObject({ seller: 'Parcel Lane', lines: [{ lotId: expect.any(String) }] }),
    );
  });

  it('says when a return date is an estimate', () => {
    const now = new Date(2027, 0, 1);
    const words = returnWords(purchase({ returnBy: '2027-01-30', returnByBasis: 'estimated', returnDays: 49 }), now);
    expect(words).toEqual({ open: true, title: 'You can probably still return it', detail: 'Until Jan 30, 29 days left. Estimated from 49 days at Parcel Lane' });
    expect(returnWords(purchase({ returnBy: '2027-01-30', returnByBasis: 'typed' }), now)?.detail).toBe('Until Jan 30, 29 days left');
  });
});
