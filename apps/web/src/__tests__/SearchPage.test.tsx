import { act, fireEvent, render, screen } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { SearchPage } from '../pages/search/SearchPage';
import type { SearchList, SearchResult } from '../pages/search/searchApi';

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
  reasons: ['E26'],
  ...extra,
});

const found: SearchList = {
  items: [result('LED bulb'), result('Hallway lamp', { tier: 'related', matchedOn: [], places: [] })],
  total: 2,
  exactTotal: 1,
  page: 1,
  pageSize: 20,
  totalPages: 1,
  wanted: null,
  meaning: null,
  understood: [{ kind: 'quantity', label: 'Quantity', value: 'more than 5', text: 'more than 5' }],
};

function Address() {
  return <output data-testid="address">{useLocation().search}</output>;
}

const PROPERTIES = 'GET /properties?archived=false&page=1&pageSize=100';
const properties = { items: [{ id: 'h', name: 'Hillside house', archivedAt: null }], total: 1, page: 1, pageSize: 100, totalPages: 1 };

function show(url: string, responses: Record<string, unknown>, permissions = ['inventory:read', 'inventory:write', 'capture:use'], ai = false) {
  const host = createTestPlatformHost({ permissions, responses: { [PROPERTIES]: properties, ...responses } });
  vi.spyOn(host.viewer, 'isFeatureEnabled').mockImplementation((feature) => ai && feature === 'ai');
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
    const asked = show('/search?q=e26+blub+more+than+5', { 'GET /search?q=e26+blub+more+than+5': found, 'GET /search?q=e26+blub': found });
    expect(await screen.findByRole('link', { name: /LED bulb/ })).toHaveTextContent('Utility room, Shelf BE26');
    expect(screen.getByText('2 results')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Best matches' })).toContainElement(screen.getAllByLabelText('1 item')[0]!);
    expect(screen.getByRole('region', { name: 'Also related' })).toHaveTextContent('Hallway lamp');
    expect(asked()).toContain('/search?q=e26+blub+more+than+5');

    fireEvent.click(screen.getByRole('button', { name: 'Remove More than 5' }));
    expect(screen.getByTestId('address')).toHaveTextContent('?q=e26+blub');
  });

  it('searches on submit, says when nothing matches, and offers what the person may do', async () => {
    const asked = show('/search', { 'GET /search?q=gasket': { ...found, items: [], total: 0, exactTotal: 0, understood: [] } }, ['inventory:read']);
    expect(screen.getByText(/Type a name/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Capture it' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search your things' }), { target: { value: 'gasket' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/Nothing matches/)).toBeInTheDocument();
    expect(asked()).toContain('/search?q=gasket');
  });

  it('offers to capture, add with the words filled in, or ask when nothing matches', async () => {
    show('/search?q=gasket', { 'GET /search?q=gasket': { ...found, items: [], total: 0, exactTotal: 0, understood: [] } });
    expect(await screen.findByRole('link', { name: 'Add by hand' })).toHaveAttribute('href', '/inventory/new?name=gasket');
    expect(screen.getByRole('link', { name: 'Capture it' })).toHaveAttribute('href', '/capture');
    expect(screen.getByRole('link', { name: 'Ask about it' })).toBeInTheDocument();
  });

  it('ignores a late answer for older words', async () => {
    let answerOld: (value: SearchList) => void = () => undefined;
    show('/search?q=bulb', {
      'GET /search?q=bulb': () => new Promise<SearchList>((resolve) => (answerOld = resolve)),
      'GET /search?q=lamp': { ...found, items: [result('Hallway lamp')], total: 1 },
    });
    const field = screen.getByRole('searchbox', { name: 'Search your things' });
    fireEvent.change(field, { target: { value: 'lamp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('link', { name: /Hallway lamp/ })).toBeInTheDocument();
    await act(async () => answerOld(found));
    expect(screen.queryByRole('link', { name: /LED bulb/ })).not.toBeInTheDocument();
  });

  it('works by keyboard alone: Enter searches and the arrows walk the results', async () => {
    show('/search', { 'GET /search?q=bulb': found });
    const field = screen.getByRole('searchbox', { name: 'Search your things' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'bulb' } });
    fireEvent.submit(screen.getByRole('search'));
    const first = await screen.findByRole('link', { name: /LED bulb/ });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(screen.getByRole('link', { name: /Hallway lamp/ })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('link', { name: /Hallway lamp/ }), { key: 'ArrowUp' });
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(field).toHaveFocus();
  });

  it('says what failed, with Retry', async () => {
    let failing = true;
    show('/search?q=bulb', {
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

  it('shows the words first, then what AI understood and added, and says when AI is off', async () => {
    const q = 'GET /search?q=something+for+walls';
    const asked = show(
      '/search?q=something+for+walls',
      { [q]: found, [`${q}&meaning=true`]: { ...found, wanted: 'Fixing to a wall', meaning: 'used' } },
      undefined,
      true,
    );
    expect(await screen.findByText('Fixing to a wall')).toBeInTheDocument();
    expect(asked()).toEqual(['/search?q=something+for+walls', '/search?q=something+for+walls&meaning=true']);
    expect(screen.getByRole('button', { name: 'Search by picture' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Have a picture of it/ })).toBeInTheDocument();
  });

  it('says in one line that meaning is off', async () => {
    const q = 'GET /search?q=bulb';
    show('/search?q=bulb', { [q]: found, [`${q}&meaning=true`]: { ...found, meaning: 'off' } }, undefined, true);
    expect(await screen.findByText(/Search by meaning and picture is off/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /LED bulb/ })).toBeInTheDocument();
  });
});
