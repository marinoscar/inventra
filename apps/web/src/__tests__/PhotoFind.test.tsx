import { fireEvent, render, screen } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { PhotoFind } from '../pages/inventory/PhotoFind';
import type { PhotoMatch, PhotoResult } from '../pages/inventory/searchApi';
import type { PutPart } from '../uploads/uploadObject';
import { invented, uploadHost } from './uploadFixtures';

const match = (name: string, why: string): PhotoMatch => ({
  productId: name,
  assetId: null,
  name,
  category: 'tools',
  totalQuantity: 1,
  unit: 'each',
  places: [{ id: 'p', path: ['Hillside house', 'Garage', 'Workbench'], quantity: 1 }],
  unplacedQuantity: 0,
  matchedOn: [],
  reasons: [],
  tier: 'related',
  why,
});
const found: PhotoResult = { meaning: 'used', seen: 'stud finder', same: [match('Stud finder', 'Same shape and screen')], similar: [match('Cordless drill', 'Also a handheld tool')] };
const putPart: PutPart = () => Promise.resolve('"etag"');

function Address() {
  return <output data-testid="address">{useLocation().pathname}</output>;
}

function show(result: PhotoResult) {
  const host = uploadHost(
    {
      'POST /search/photo': result,
      'POST /search/reject': undefined,
      'POST /captures': { id: 'c1', status: 'processing', proposals: [], photos: [], groups: [] },
    },
    ['inventory:read', 'capture:use'],
  );
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/inventory/search']}>
        <PhotoFind file={invented('finder.jpg')} onClose={() => undefined} putPart={putPart} />
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

describe('PhotoFind', () => {
  it('shows the same one and similar things, drops "Not this one", and adds from the photo', async () => {
    const host = show(found);
    expect(screen.getByText('Reading your photo')).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Same one' })).toHaveTextContent('Same shape and screen');
    expect(screen.getByRole('region', { name: 'Similar things' })).toHaveTextContent('Cordless drill');

    fireEvent.click(screen.getByRole('button', { name: 'Not this one' }));
    expect(screen.queryByRole('region', { name: 'Same one' })).not.toBeInTheDocument();
    expect(host.requests.map((request) => request.path)).toContain('/search/reject');

    fireEvent.click(screen.getByRole('button', { name: 'Add it from this photo' }));
    expect(await screen.findByText('/capture/c1')).toBeInTheDocument();
  });

  it('says AI is off', async () => {
    show({ meaning: 'off', seen: null, same: [], similar: [] });
    expect(await screen.findByText(/Search by meaning and picture is off/)).toBeInTheDocument();
  });
});
