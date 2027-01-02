import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter } from 'react-router-dom';

import { InventoryAlertsPage } from '../pages/admin/InventoryAlertsPage';
import { NeedsAttention } from '../pages/ask/NeedsAttention';

const alert = { productId: 'p', unit: 'each', keepAtLeast: null, expiresOn: null, place: null };

function show(element: React.ReactElement, permissions: string[], responses: Record<string, unknown>) {
  const host = createTestPlatformHost({ permissions, responses });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter>{element}</MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

describe('inventory alerts', () => {
  it('lists what expires and runs low under Needs attention, opening the item', async () => {
    show(<NeedsAttention />, ['inventory:read'], {
      'GET /alerts': {
        daysBefore: 7,
        items: [
          { ...alert, id: '1', kind: 'expiring', name: 'Invented flour', quantity: 1, expiresOn: '2026-01-09', place: 'Pantry' },
          { ...alert, id: '2', kind: 'low', name: 'Invented batteries', quantity: 3, keepAtLeast: 8 },
        ],
      },
    });
    const flour = await screen.findByRole('link', { name: /Invented flour expires Jan 9/ });
    expect(flour).toHaveTextContent('1, Pantry');
    expect(flour).toHaveAttribute('href', '/inventory/products/p');
    expect(screen.getByRole('link', { name: /Invented batteries is low/ })).toHaveTextContent('3 left, you keep 8');
  });

  it('saves the two settings', async () => {
    const document = { version: 1, inventoryAlerts: { daysBefore: 7, hour: 8 } };
    const host = show(<InventoryAlertsPage />, ['system_settings:read', 'system_settings:write'], {
      'GET /system-settings': document,
      'PATCH /system-settings': { ...document, version: 2, inventoryAlerts: { daysBefore: 10, hour: 8 } },
    });
    fireEvent.change(await screen.findByLabelText('Days before expiry'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText('Saved.')).toBeInTheDocument());
    expect(host.requests.find((r) => r.method === 'PATCH')?.body).toEqual({ inventoryAlerts: { daysBefore: 10, hour: 8 } });
  });
});
