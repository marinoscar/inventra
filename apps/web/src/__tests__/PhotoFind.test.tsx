import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { PhotoFind } from '../pages/search/PhotoFind';
import type { PhotoMatch, PhotoResult } from '../pages/search/searchApi';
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

  it('shows nothing of the last photo for a new one', async () => {
    const host = uploadHost({ 'POST /search/photo': found, 'POST /search/reject': undefined }, ['inventory:read']);
    const panel = (file: File) => (
      <PlatformHostProvider host={host}>
        <MemoryRouter>
          <PhotoFind file={file} onClose={() => undefined} putPart={putPart} />
        </MemoryRouter>
      </PlatformHostProvider>
    );
    const { rerender } = render(panel(invented('finder.jpg')));
    fireEvent.click(await screen.findByRole('button', { name: 'Not this one' }));
    rerender(panel(invented('other.jpg')));
    // At once: no result of the first photo while the second is searched.
    expect(screen.queryByRole('region', { name: 'Similar things' })).not.toBeInTheDocument();
    // And what was rejected for the first is offered again for the second.
    expect(await screen.findByRole('region', { name: 'Same one' })).toBeInTheDocument();
  });

  it('removes a photo left before it was searched, and leaves a searched one to the API', async () => {
    const processing = { 'GET /storage/objects/o1': { id: 'o1', status: 'processing' }, 'POST /storage/objects/o1/upload/complete': { id: 'o1', status: 'processing' } };
    const panel = (host: ReturnType<typeof uploadHost>) =>
      render(
        <PlatformHostProvider host={host}>
          <MemoryRouter>
            <PhotoFind file={invented('finder.jpg')} onClose={() => undefined} putPart={putPart} />
          </MemoryRouter>
        </PlatformHostProvider>,
      );
    const removed = (host: ReturnType<typeof uploadHost>) => host.requests.filter((request) => request.method === 'DELETE').map((request) => request.path);

    const early = uploadHost(processing, ['inventory:read']);
    const left = panel(early);
    await waitFor(() => expect(early.requests.map((request) => request.path)).toContain('/storage/objects/o1/upload/complete'));
    left.unmount();
    await waitFor(() => expect(removed(early)).toEqual(['/storage/objects/o1']));

    const late = uploadHost({ 'POST /search/photo': found }, ['inventory:read']);
    const searched = panel(late);
    await screen.findByRole('region', { name: 'Same one' });
    searched.unmount();
    expect(removed(late)).toEqual([]);
  });

  it('says AI is off', async () => {
    show({ meaning: 'off', seen: null, same: [], similar: [] });
    expect(await screen.findByText(/Search by meaning and picture is off/)).toBeInTheDocument();
  });
});
