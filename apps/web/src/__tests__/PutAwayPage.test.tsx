import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { PutAwayPage } from '../pages/putaway/PutAwayPage';

const northgate = { id: 'p1', seller: 'Northgate Hardware', purchasedOn: '2026-12-12' };
const thing = (lotId: string, name: string, quantity: number, purchase: typeof northgate | null) => ({
  lotId,
  assetId: null,
  productId: lotId,
  name,
  categoryId: null,
  quantity,
  unit: 'count',
  purchase,
  usualPlace: null,
});
const items = [thing('a', 'Drill bit set', 1, northgate), thing('b', 'LED bulb', 8, northgate), thing('c', 'Claw hammer', 1, null)];
const list = { items, total: 3, totalPages: 1 };
const garage = { id: 'g', propertyId: 'h', parentId: null, name: 'Garage', kind: 'room', path: ['Garage'], archivedAt: null };

function renderPage() {
  const host = createTestPlatformHost({
    permissions: ['inventory:read', 'inventory:write', 'places:read'],
    responses: {
      'GET /movements/put-away?page=1&pageSize=100': list,
      'GET /places/g': garage,
      'GET /properties': { items: [{ id: 'h', name: 'Hillside house', archivedAt: null }], total: 1, totalPages: 1 },
      'GET /properties/h/places': [garage],
      'POST /movements/put-away': { movementIds: ['m1', 'm2'] },
    },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/put-away?place=g']}>
        <Routes>
          <Route path="/put-away" element={<PutAwayPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

describe('PutAwayPage', () => {
  beforeEach(() => localStorage.clear());

  it('groups by purchase, then Other', async () => {
    renderPage();
    const bought = await screen.findByRole('region', { name: 'Northgate Hardware' });
    expect(bought).toHaveTextContent('Bought Dec 12');
    expect(within(bought).getByRole('button', { name: 'Choose all 2' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Other' })).toHaveTextContent('Added by hand');
  });

  it('counts the chosen on the button, and puts part of a quantity away', async () => {
    const host = renderPage();
    // A checkbox is a native control: Space and a press are the same event.
    fireEvent.click(await screen.findByRole('checkbox', { name: /Drill bit set/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /LED bulb/ }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'How many of LED bulb' }), { target: { value: '2' } });
    const button = await screen.findByRole('button', { name: 'Put 2 in Garage' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await screen.findByText('2 things put in Garage');
    const sent = host.requests.find((request) => request.method === 'POST')!;
    expect(sent.path).toBe('/movements/put-away');
    expect(sent.body).toEqual({ toPlaceId: 'g', items: [{ lotId: 'a' }, { lotId: 'b', quantity: 2 }] });
  });
});
