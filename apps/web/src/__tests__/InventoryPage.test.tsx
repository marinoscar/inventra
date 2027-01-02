import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { InventoryPage } from '../pages/inventory/InventoryPage';
import type { InventoryList, InventoryRow } from '../pages/inventory/api';
import { picture } from './pictureFixtures';

// jsdom lays nothing out, and the table picks its layout from its own width.
// (The platform's stubs come with its conformance suite and that suite's extra packages.)
let width = 1400;
const setContainerWidth = (next: number) => (width = next);
beforeAll(() => {
  Object.defineProperties(HTMLElement.prototype, {
    offsetWidth: { configurable: true, get: () => width },
    clientWidth: { configurable: true, get: () => width },
    offsetHeight: { configurable: true, get: () => 900 },
    clientHeight: { configurable: true, get: () => 900 },
  });
  HTMLElement.prototype.getBoundingClientRect = () => ({ width, height: 900, top: 0, left: 0, right: width, bottom: 900, x: 0, y: 0 }) as DOMRect;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback([{ target, contentRect: { width, height: 900 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    },
  );
});
beforeEach(() => {
  setContainerWidth(1400);
  localStorage.clear();
});

const row = (extra: Partial<InventoryRow> & Pick<InventoryRow, 'productId' | 'name'>): InventoryRow => ({
  assetId: null,
  category: null,
  kind: 'stock',
  totalQuantity: 1,
  unit: 'each',
  low: false,
  places: [],
  unplacedQuantity: 0,
  nextExpiry: null,
  lastConfirmedAt: null,
  ...extra,
});

const rows: InventoryRow[] = [
  row({
    productId: 'b',
    name: 'AA batteries',
    category: 'batteries',
    totalQuantity: 3,
    low: true,
    nextExpiry: '2000-01-01',
    places: [{ id: 'd2', path: ['Hillside house', 'Utility room', 'Drawer 2'], quantity: 3 }],
  }),
  row({
    productId: 'g',
    assetId: 'g1',
    name: 'Portable generator',
    kind: 'asset',
    places: [{ id: 'cl', path: ['Lake cabin', 'Closet'], quantity: 1 }],
  }),
  row({ productId: 's', name: 'Brass screws', totalQuantity: 40 }),
];

const listOf = (items: InventoryRow[], extra: Partial<InventoryList> = {}): InventoryList => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: items.length ? 1 : 0,
  ...extra,
});

const properties = {
  items: [
    { id: 'h', name: 'Hillside house', archivedAt: null },
    { id: 'c', name: 'Lake cabin', archivedAt: null },
  ],
  total: 2,
  page: 1,
  pageSize: 100,
  totalPages: 1,
};
const PROPERTIES = 'GET /properties?archived=false&page=1&pageSize=100';

let back: () => void;
function Address() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  back = () => navigate(-1);
  return <div data-testid="address">{pathname + search}</div>;
}

function renderPage({
  path = '/inventory',
  permissions = ['inventory:read', 'inventory:write'],
  answers = {} as Record<string, unknown>,
} = {}) {
  const host = createTestPlatformHost({
    permissions,
    responses: {
      'GET /inventory': listOf(rows),
      'GET /inventory?pageSize=1': listOf(rows.slice(0, 1), { total: 412 }),
      [PROPERTIES]: properties,
      ...answers,
    },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const asked = () => host.requests.map((request) => request.path).filter((each) => each.startsWith('/inventory') && each !== '/inventory?pageSize=1');
  return { host, asked };
}

const address = () => screen.getByTestId('address').textContent;
const chip = (name: string) => screen.getByRole('button', { name });

describe('InventoryPage', () => {
  it('says when only part of the stock has a place', async () => {
    const part = row({
      productId: 'p',
      name: 'Glue sticks',
      totalQuantity: 7,
      unplacedQuantity: 5,
      places: [{ id: 'g', path: ['Hillside house', 'Garage'], quantity: 2 }],
    });
    renderPage({ answers: { 'GET /inventory': listOf([part]) } });

    expect(await screen.findByText('Garage, and some with no place')).toBeInTheDocument();
  });

  it('opens the full search with the words on Enter', async () => {
    renderPage();
    const box = await screen.findByRole('searchbox');
    fireEvent.change(box, { target: { value: 'e26 blub' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(address()).toBe('/inventory/search?q=e26+blub');
  });

  it('shows the count, the chips and each thing with where it is and how much', async () => {
    renderPage();

    expect(await screen.findByRole('link', { name: 'AA batteries' })).toHaveAttribute('href', '/inventory/products/b');
    expect(screen.getByRole('link', { name: 'Portable generator' })).toHaveAttribute('href', '/inventory/assets/g1');
    expect(await screen.findByText('412 things in 2 properties')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add by hand' })).toHaveAttribute('href', '/inventory/new');
    const filters = within(screen.getByRole('group', { name: 'Filters' }));
    expect(filters.getAllByRole('button').map((each) => each.textContent)).toEqual([
      'Everything',
      'Assets',
      'Stock',
      'No place yet',
      'Hillside house',
      'Lake cabin',
      'Archived',
    ]);
    expect(chip('Everything')).toHaveAttribute('aria-pressed', 'true');
    // The first property goes without saying; another is named.
    expect(screen.getByText('Utility room, Drawer 2')).toBeInTheDocument();
    expect(screen.getByText('Lake cabin, Closet')).toBeInTheDocument();
    expect(screen.getByText('No place yet', { selector: '.MuiDataGrid-cell span' })).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
  });

  it('is a card per item on a phone, with name, place and quantity', async () => {
    setContainerWidth(360);
    renderPage();

    const card = within(await screen.findByRole('listitem', { name: 'AA batteries' }));
    expect(card.getByText('Utility room, Drawer 2')).toBeInTheDocument();
    expect(card.getByText('3')).toBeInTheDocument();
    fireEvent.click(card.getByText('3'));
    expect(address()).toBe('/inventory/products/b');
  });

  it('opens an item from anywhere on its row', async () => {
    renderPage();

    fireEvent.click(await screen.findByText('Lake cabin, Closet'));
    expect(address()).toBe('/inventory/assets/g1');
  });

  it('asks the API for what the address says, and keeps it through a reload', async () => {
    const path = '/inventory?q=drill&kind=asset&propertyId=h&sort=-quantity&page=2';
    const query = '/inventory?q=drill&kind=asset&propertyId=h&sort=-quantity&page=2';
    const { asked } = renderPage({ path, answers: { [`GET ${query}`]: listOf(rows, { total: 23, page: 2, totalPages: 2 }) } });

    await screen.findByRole('link', { name: 'AA batteries' });
    expect(asked()).toEqual([query]);
    expect(screen.getByRole('searchbox', { name: 'Search by name' })).toHaveValue('drill');
    expect(chip('Assets')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(chip('Hillside house')).toHaveAttribute('aria-pressed', 'true'));
    expect(chip('Everything')).toHaveAttribute('aria-pressed', 'false');
    expect(address()).toBe(path);
  });

  it('writes filters, search and sort to the address, and Back undoes a filter', async () => {
    const { asked } = renderPage({
      answers: {
        'GET /inventory?kind=stock': listOf(rows),
        'GET /inventory?kind=stock&noPlace=true': listOf(rows),
        'GET /inventory?q=screws&kind=stock&noPlace=true': listOf(rows),
        'GET /inventory?q=screws&kind=stock&noPlace=true&sort=name': listOf(rows),
      },
    });
    await screen.findByRole('link', { name: 'AA batteries' });

    fireEvent.click(chip('Stock'));
    expect(address()).toBe('/inventory?kind=stock');
    fireEvent.click(chip('No place yet'));
    expect(address()).toBe('/inventory?kind=stock&noPlace=true');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'screws' } });
    await waitFor(() => expect(address()).toBe('/inventory?kind=stock&noPlace=true&q=screws'));
    fireEvent.click(screen.getByRole('columnheader', { name: /Item/ }));
    await waitFor(() => expect(address()).toBe('/inventory?kind=stock&noPlace=true&q=screws&sort=name'));
    await waitFor(() => expect(asked()).toContain('/inventory?q=screws&kind=stock&noPlace=true&sort=name'));

    back();
    await waitFor(() => expect(address()).toBe('/inventory?kind=stock&noPlace=true&q=screws'));
    back();
    // The search replaced the entry it was typed on, so Back leaves the last filter.
    await waitFor(() => expect(address()).toBe('/inventory?kind=stock'));
    await waitFor(() => expect(screen.getByRole('searchbox')).toHaveValue(''));
  });

  it('reaches archived items with a chip, also when everything is archived', async () => {
    renderPage({
      answers: {
        'GET /inventory': listOf([]),
        'GET /inventory?pageSize=1': listOf([]),
        'GET /inventory?archived=true&pageSize=1': listOf(rows.slice(2, 3)),
        'GET /inventory?archived=true': listOf(rows.slice(2, 3)),
      },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'See archived items' }));

    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('/inventory?archived=true'));
    expect(await screen.findByRole('link', { name: 'Brass screws' })).toBeInTheDocument();
    const chip = screen.getByRole('button', { name: 'Archived' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip);
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('/inventory'));
  });

  it('says what to do first when there is nothing', async () => {
    renderPage({ answers: { 'GET /inventory': listOf([]), 'GET /inventory?pageSize=1': listOf([]) } });

    expect(await screen.findByText('Nothing here yet. Add your first item.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add by hand' })).toHaveAttribute('href', '/inventory/new');
    expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
  });

  it('says there is no match, and clears the filters', async () => {
    renderPage({ path: '/inventory?kind=asset&q=nothing', answers: { 'GET /inventory?q=nothing&kind=asset': listOf([]) } });

    expect(await screen.findByText('No match')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(address()).toBe('/inventory');
    expect(await screen.findByRole('link', { name: 'AA batteries' })).toBeInTheDocument();
  });

  it('says what failed and retries', async () => {
    let fail = true;
    renderPage({
      answers: {
        'GET /inventory': () => {
          if (fail) throw createTestApiError(500, 'The database is away');
          return listOf(rows);
        },
      },
    });

    expect(await screen.findByText(/The database is away/)).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('link', { name: 'AA batteries' })).toBeInTheDocument();
  });

  it('goes to the last page when the address points past it', async () => {
    renderPage({ path: '/inventory?page=9', answers: { 'GET /inventory?page=9': listOf([], { total: 3, page: 9, totalPages: 1 }) } });

    await screen.findByRole('link', { name: 'AA batteries' });
    expect(address()).toBe('/inventory');
  });

  it('shows the things as pictures, and remembers the choice', async () => {
    const drill = row({ productId: 'd', name: 'Cordless drill', picture: picture('drill'), places: [{ id: 'a', path: ['Hillside house', 'Attic'], quantity: 1 }] });
    const two = row({
      productId: 'g',
      name: 'Work gloves',
      totalQuantity: 2,
      places: ['Garage', 'Shed'].map((name) => ({ id: name, path: ['Hillside house', name], quantity: 1 })),
    });
    renderPage({ answers: { 'GET /inventory': listOf([drill, two]) } });
    await screen.findByRole('link', { name: 'Cordless drill' });
    expect(chip('List')).toHaveAttribute('aria-pressed', 'true');
    // A list thumbnail is the picture itself.
    expect(screen.getByRole('img', { name: 'Cordless drill' })).toHaveAttribute('srcset', expect.stringContaining('drill-320'));

    fireEvent.click(chip('Pictures'));

    const cards = within(screen.getByRole('list', { name: 'Inventory' })).getAllByRole('listitem');
    expect(cards.map((each) => each.textContent)).toEqual(['Cordless drillAttic1', 'Work gloves2 places2']);
    expect(within(cards[0]!).getByRole('link', { name: 'Cordless drill' })).toHaveAttribute('href', '/inventory/products/d');
    expect(chip('Pictures')).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens as pictures again on this device', async () => {
    localStorage.setItem('inventra.inventory.view', 'pictures');
    renderPage();

    expect(await screen.findByRole('list', { name: 'Inventory' })).toBeInTheDocument();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('offers no adding to a reader', async () => {
    renderPage({ permissions: ['inventory:read'] });

    await screen.findByRole('link', { name: 'AA batteries' });
    expect(screen.queryByRole('link', { name: 'Add by hand' })).not.toBeInTheDocument();
  });
});
