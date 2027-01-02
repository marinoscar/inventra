import { fireEvent, render, screen } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { SearchPage } from '../pages/inventory/SearchPage';
import type { SearchList, SearchResult } from '../pages/inventory/searchApi';

const result = (name: string, extra: Partial<SearchResult> = {}): SearchResult => ({
  productId: name,
  assetId: null,
  name,
  category: 'lighting',
  totalQuantity: 10,
  unit: 'each',
  places: [{ id: 's', path: ['Hillside house', 'Utility room', 'Shelf B'], quantity: 10 }],
  unplacedQuantity: 0,
  matchedOn: [
    { field: 'name', label: 'Name', value: name },
    { field: 'attributes.base', label: 'Base', value: 'E26' },
  ],
  tier: 'exact',
  ...extra,
});

const found: SearchList = {
  items: [result('LED bulb'), result('Hallway lamp', { tier: 'related', matchedOn: [], places: [] })],
  total: 2,
  exactTotal: 1,
  page: 1,
  pageSize: 20,
  totalPages: 1,
  understood: [{ kind: 'quantity', label: 'Quantity', value: 'more than 5', text: 'more than 5' }],
};

function Address() {
  return <output data-testid="address">{useLocation().search}</output>;
}

const PROPERTIES = 'GET /properties?archived=false&page=1&pageSize=100';
const properties = { items: [{ id: 'h', name: 'Hillside house', archivedAt: null }], total: 1, page: 1, pageSize: 100, totalPages: 1 };

function show(url: string, responses: Record<string, unknown>, permissions = ['inventory:read', 'inventory:write', 'capture:use']) {
  const host = createTestPlatformHost({ permissions, responses: { [PROPERTIES]: properties, ...responses } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[url]}>
        <SearchPage />
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return () => host.requests.map((request) => request.path).filter((path) => path.startsWith('/search'));
}

describe('SearchPage', () => {
  it('shows exact and related results with what matched, and removes an understood fact', async () => {
    const asked = show('/inventory/search?q=e26+blub+more+than+5', { 'GET /search?q=e26+blub+more+than+5': found, 'GET /search?q=e26+blub': found });
    expect(await screen.findByRole('link', { name: /LED bulb/ })).toHaveTextContent('Utility room, Shelf B. Matched: name, base');
    expect(screen.getByText('2 results for "e26 blub more than 5"')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Exact matches' })).toHaveTextContent('1 item');
    expect(screen.getByRole('region', { name: 'Related' })).toHaveTextContent('Hallway lamp');
    expect(asked()).toContain('/search?q=e26+blub+more+than+5');

    fireEvent.click(screen.getByRole('button', { name: 'Quantity: more than 5' }).querySelector('svg')!);
    expect(screen.getByTestId('address')).toHaveTextContent('?q=e26+blub');
  });

  it('searches on submit, says when nothing matches, and offers what the person may do', async () => {
    const asked = show('/inventory/search', { 'GET /search?q=gasket': { ...found, items: [], total: 0, exactTotal: 0, understood: [] } }, ['inventory:read']);
    expect(screen.getByText(/Type a name/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Capture it' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search your things' }), { target: { value: 'gasket' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/Nothing matches/)).toBeInTheDocument();
    expect(asked()).toContain('/search?q=gasket');
  });

  it('says what failed, with Retry', async () => {
    let failing = true;
    show('/inventory/search?q=bulb', {
      'GET /search?q=bulb': () => {
        if (failing) throw createTestApiError(500, 'The database is away');
        return found;
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('The search did not run.');
    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: /LED bulb/ })).toBeInTheDocument();
  });
});
