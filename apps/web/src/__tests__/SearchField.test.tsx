import { fireEvent, render, screen } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { TopSearch } from '../pages/search/SearchField';
import type { SearchResult } from '../pages/search/searchApi';

const item = (name: string): SearchResult => ({
  productId: name,
  assetId: null,
  name,
  category: 'tools',
  totalQuantity: 1,
  unit: 'each',
  places: [{ id: 'g', path: ['Hillside house', 'Garage', 'Workbench'], quantity: 1 }],
  unplacedQuantity: 0,
  matchedOn: [],
  tier: 'exact',
  reasons: [],
});

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}

function show(permissions = ['inventory:read']) {
  const host = createTestPlatformHost({
    permissions,
    responses: { 'GET /search?q=stud&pageSize=5': { items: [item('Stud finder'), item('Stud wall kit')], total: 7 } },
  });
  vi.spyOn(host.viewer, 'isFeatureEnabled').mockReturnValue(false);
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/inventory']}>
        <input aria-label="Another field" />
        <TopSearch />
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return () => host.requests.map((request) => request.path);
}

const box = () => screen.queryByRole('combobox', { name: 'Search your things' });

describe('TopSearch', () => {
  it('does not open while typing in another field', () => {
    show();
    const other = screen.getByRole('textbox', { name: 'Another field' });
    fireEvent.keyDown(other, { key: '/' });
    fireEvent.keyDown(other, { key: 'k', ctrlKey: true });
    expect(box()).not.toBeInTheDocument();
  });

  it.each([
    ['/', {}],
    ['k', { ctrlKey: true }],
  ])('opens with %s, shows the first results, and arrows and Enter open one', async (key, modifiers) => {
    const asked = show();
    fireEvent.keyDown(document.body, { key, ...modifiers });
    const field = box()!;
    fireEvent.change(field, { target: { value: 'stud' } });
    expect(await screen.findByRole('option', { name: /Stud finder/ })).toBeInTheDocument();
    expect(screen.getByText('7 results')).toBeInTheDocument();
    expect(asked()).toEqual(['/search?q=stud&pageSize=5']);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByTestId('address')).toHaveTextContent('/inventory/products/Stud wall kit');
  });

  it('shows all on Enter', () => {
    show();
    fireEvent.click(screen.getAllByRole('button', { name: /Search your things/ })[0]!);
    fireEvent.change(box()!, { target: { value: 'stud' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByTestId('address')).toHaveTextContent('/search?q=stud');
  });

  it('is not there without the permission', () => {
    show([]);
    fireEvent.keyDown(document.body, { key: '/' });
    expect(screen.queryByRole('button', { name: /Search your things/ })).not.toBeInTheDocument();
    expect(box()).not.toBeInTheDocument();
  });
});
