import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { AssetPage } from '../pages/inventory/AssetPage';
import { ItemPage } from '../pages/inventory/ItemPage';
import { PlaceEvidence } from '../pages/properties/PlaceEvidence';
import { asset, drill } from './itemFixtures';
import { evidence, picture } from './pictureFixtures';

const photo = evidence('bench', { title: 'Photo of the drill on the bench' }, { isMain: true });
const label = evidence('label', { title: 'Photo of the label' });
const invoice = evidence('invoice', { title: null, kind: 'invoice', mimeType: 'application/pdf', picture: null });
const list = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100, totalPages: 1 });

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function open({ permissions = ['inventory:read', 'inventory:write'], answers = {} as Record<string, unknown>, path = '/inventory/products/drill' } = {}) {
  const host = createTestPlatformHost({
    permissions,
    responses: {
      'GET /movements': { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 },
      'GET /products/drill': drill({ picture: picture('bench') }),
      'GET /assets/a1': asset(),
      'GET /evidence?productId=drill&pageSize=100': list([photo, label, invoice]),
      ...answers,
    },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="inventory/products/:id" element={<ItemPage />} />
          <Route path="inventory/assets/:id" element={<AssetPage />} />
          <Route
            path="place"
            element={
              <PlaceEvidence
                archived={false}
                onChanged={() => {}}
                place={{ id: 'p1', propertyId: 'h', parentId: null, name: 'Attic', kind: 'room', sortOrder: 0, description: null,
  extraDetails: [],
  archivedAt: null, labelCode: 'x', depth: 1, path: ['Attic'], contents: { places: 0, lots: 0, assets: 0 } }}
              />
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

const card = () => screen.findByRole('region', { name: 'Photos and documents' });

describe('the photos and documents card', () => {
  it('shows each file with its kind and date, and offers to add', async () => {
    open();
    const region = await card();

    expect(await within(region).findByRole('button', { name: 'Open Photo of the label' })).toBeInTheDocument();
    expect(within(region).getAllByText(/^Photo, Dec 14/)).toHaveLength(2);
    expect(within(region).getByText(/^Invoice, Dec 14/)).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Add a photo or document' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photo or document' })).toBeInTheDocument();
  });

  it('opens the viewer on the tapped photo, where it becomes the main one', async () => {
    const host = open({ answers: { 'PUT /inventory/products/drill/main-picture': {} } });
    fireEvent.click(await within(await card()).findByRole('button', { name: 'Open Photo of the label' }));

    const viewer = await screen.findByRole('dialog', { name: 'Pictures of Invented drill' });
    fireEvent.click(await within(viewer).findByRole('button', { name: 'Use as main picture' }));

    await waitFor(() =>
      expect(host.requests.find((r) => r.method === 'PUT')).toMatchObject({ body: { evidenceId: 'label' } }),
    );
  });

  it('opens a document on its own page', async () => {
    open();
    fireEvent.click(await within(await card()).findByRole('button', { name: /^Open Invoice/ }));

    expect(screen.getByTestId('where')).toHaveTextContent('/evidence/invoice');
  });

  it("shows a thing's files and its product's", async () => {
    open({
      path: '/inventory/assets/a1',
      answers: { 'GET /evidence?assetId=a1&pageSize=100': list([label]), 'GET /evidence?productId=drill&pageSize=100': list([invoice]) },
    });
    const region = await card();

    expect(await within(region).findByRole('button', { name: 'Open Photo of the label' })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: /^Open Invoice/ })).toBeInTheDocument();
  });

  it('links something already stored to a place', async () => {
    const host = open({
      path: '/place',
      answers: {
        'GET /evidence?placeId=p1&pageSize=100': list([]),
        'GET /evidence?page=1&pageSize=40': list([label]),
        'GET /storage/status': { configured: true },
        'GET /storage/objects/status': { configured: true },
        'POST /evidence/label/links': {},
      },
    });
    fireEvent.click(await within(await card()).findByRole('button', { name: 'Add a photo or document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add photo or document' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Already stored' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Photo of the label' }));

    await waitFor(() => expect(host.requests.find((r) => r.method === 'POST')).toMatchObject({ body: { placeId: 'p1' } }));
  });

  it('offers a viewer no way to add', async () => {
    open({ permissions: ['inventory:read'] });
    const region = await card();
    await within(region).findByRole('button', { name: 'Open Photo of the label' });

    expect(within(region).queryByRole('button', { name: 'Add a photo or document' })).not.toBeInTheDocument();
  });

  it('is absent where no files can be stored', async () => {
    open({
      answers: {
        'GET /evidence?productId=drill&pageSize=100': () => {
          throw createTestApiError(404, 'Cannot GET /api/evidence');
        },
      },
    });
    await screen.findByRole('heading', { level: 1 });

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Photos and documents' })).not.toBeInTheDocument());
  });
});
