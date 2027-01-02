import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';

import { clearAdded, peekAdded } from '../pages/inventory/added';
import { AddItemPage } from '../pages/inventory/AddItemPage';
import { responses } from './propertiesFixtures';

const WRITER = ['inventory:read', 'inventory:write', 'places:read', 'places:write'];
const none = { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 };
const here = {
  ...none,
  items: [
    {
      productId: 'bulb',
      assetId: null,
      name: 'LED bulb, E26, warm white',
      category: 'lighting',
      kind: 'stock',
      totalQuantity: 2,
      unit: 'each',
      unplacedQuantity: 0,
      places: [{ id: 'closet', path: ['Hillside house', 'Hall closet'], quantity: 2 }],
    },
  ],
  total: 1,
};
const search = (q: string) => `GET /inventory?${new URLSearchParams({ q, pageSize: '10' })}`;
const made = { productId: 'p1', lotId: 'l1', assetId: null };

function Address() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="address">{location.pathname}</div>
      <button type="button" onClick={() => navigate(-1)}>
        browser back
      </button>
    </>
  );
}

type Entry = string | { pathname: string; search: string; state: unknown };

function renderPage(answers: Record<string, unknown> = {}, entries: Entry[] = ['/inventory/new']) {
  const host = createTestPlatformHost({
    permissions: WRITER,
    responses: { ...responses, [search('Invented glue')]: none, [search('LED bulb')]: here, 'POST /inventory/items': made, ...answers },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <AddItemPage />
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const posted = () => host.requests.filter((request) => request.method === 'POST').map((request) => request.body);
  return { host, posted };
}

const address = () => screen.getByTestId('address').textContent;
const box = (name: RegExp) => screen.getByRole('textbox', { name });
const number = (name: RegExp) => screen.getByRole('spinbutton', { name });
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const choose = (label: RegExp, option: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
};
const addItem = () => fireEvent.click(screen.getByRole('button', { name: 'Add item' }));

describe('AddItemPage', () => {
  it('asks for a name, a category and how many before it saves', () => {
    const { posted } = renderPage();
    addItem();

    expect(screen.getByText('Give it a name')).toBeInTheDocument();
    expect(screen.getByText('Choose a category')).toBeInTheDocument();
    expect(screen.getByText('Say how many, more than 0')).toBeInTheDocument();
    expect(posted()).toEqual([]);
  });

  it('saves with name, category, how many and where, then opens the item', async () => {
    const { posted } = renderPage();
    type(box(/Name/), ' Invented glue ');
    choose(/Category/, 'Supplies');
    type(number(/How many/), '3');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Where' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Hillside house › Pantry' }));
    addItem();

    await waitFor(() => expect(address()).toBe('/inventory/products/p1'));
    expect(posted()).toEqual([{ kind: 'stock', name: 'Invented glue', categoryId: 'supplies', attributes: {}, quantity: 3, placeId: 'pantry' }]);
  });

  it("draws the category's own fields and sends them, with the dates and the minimum", async () => {
    const { posted } = renderPage();
    type(box(/Name/), 'Invented glue');
    choose(/Category/, 'Lighting');
    expect(screen.getByText(/Lighting asks for base, power, color, shape and dimmable/)).toBeInTheDocument();

    choose(/Base/, 'E26');
    type(number(/Power/), '8');
    type(number(/How many/), '4');
    type(screen.getByLabelText('Bought'), '2026-12-12');
    type(number(/Keep at least/), '4');
    addItem();

    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]).toEqual({
      kind: 'stock',
      name: 'Invented glue',
      categoryId: 'lighting',
      attributes: { base: 'E26', power: 8 },
      keepAtLeast: 4,
      quantity: 4,
      acquiredOn: '2026-12-12',
    });
  });

  it('lets the category pick one thing to track, which has no count', async () => {
    const { posted } = renderPage({ 'POST /inventory/items': { productId: 'p1', lotId: null, assetId: 'a1' } });
    type(box(/Name/), 'Invented glue');
    choose(/Category/, 'Tools');

    expect(screen.getByRole('button', { name: 'One thing I track' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('spinbutton', { name: /How many/ })).not.toBeInTheDocument();
    addItem();

    await waitFor(() => expect(address()).toBe('/inventory/assets/a1'));
    expect(posted()).toEqual([{ kind: 'asset', name: 'Invented glue', categoryId: 'tools', attributes: {} }]);
  });

  it('offers a similar item, and adds to it only when asked', async () => {
    const { posted } = renderPage();
    type(box(/Name/), 'LED bulb');

    expect(await screen.findByText('Already here?')).toBeInTheDocument();
    expect(screen.getByText('1 similar')).toBeInTheDocument();
    expect(screen.getByText('2 in Hall closet')).toBeInTheDocument();
    expect(posted()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Add to this one' }));
    expect(box(/Name/)).toHaveValue('LED bulb, E26, warm white');
    type(number(/How many/), '4');
    addItem();

    await waitFor(() => expect(posted()).toEqual([{ kind: 'stock', productId: 'bulb', quantity: 4 }]));
  });

  it('makes a new item when the person says it is different', async () => {
    const { posted } = renderPage();
    type(box(/Name/), 'LED bulb');
    fireEvent.click(await screen.findByRole('button', { name: 'It is different' }));
    expect(screen.queryByText('Already here?')).not.toBeInTheDocument();

    choose(/Category/, 'Lighting');
    type(number(/How many/), '1');
    addItem();

    await waitFor(() => expect(posted()[0]).toMatchObject({ name: 'LED bulb' }));
    expect(posted()[0]).not.toHaveProperty('productId');
  });

  it('keeps the place and category for another one', async () => {
    const { posted } = renderPage();
    type(box(/Name/), 'Invented glue');
    choose(/Category/, 'Supplies');
    type(number(/How many/), '1');
    fireEvent.click(screen.getByRole('button', { name: 'Add and add another' }));

    expect(await screen.findByText(/Added Invented glue/)).toBeInTheDocument();
    expect(posted()).toHaveLength(1);
    expect(box(/Name/)).toHaveValue('');
    expect(number(/How many/)).toHaveValue(null);
    expect(screen.getByRole('combobox', { name: /Category/ })).toHaveTextContent('Supplies');
    expect(address()).toBe('/inventory/new');
  });

  it('shows what the server refused on the field it refused', async () => {
    renderPage({
      'POST /inventory/items': () => {
        throw createTestApiError(400, 'Validation failed', 'VALIDATION_ERROR', {
          issues: [
            { path: 'name', message: 'Too long a name' },
            { path: 'attributes.base', message: 'Not a base we know' },
          ],
        });
      },
    });
    type(box(/Name/), 'Invented glue');
    choose(/Category/, 'Lighting');
    type(number(/How many/), '1');
    addItem();

    expect(await screen.findByText('Too long a name')).toBeInTheDocument();
    expect(screen.getByText('Not a base we know')).toBeInTheDocument();
    expect(box(/Name/)).toHaveAttribute('aria-invalid', 'true');
    expect(address()).toBe('/inventory/new');
  });
});

describe('AddItemPage from a place', () => {
  const shelf = { id: 'gshelf', propertyId: 'h', name: 'Shelf 1', path: ['Garage', 'Shelf 1'] };
  const garage = { id: 'garage', propertyId: 'h', name: 'Garage', path: ['Garage'] };
  const place = '/properties/h/places/garage';
  const fromPlace: Entry[] = [place, { pathname: '/inventory/new', search: '?place=garage', state: { from: place } }];
  const answers = { 'GET /places/garage': garage, 'GET /places/gshelf': shelf };
  const fill = () => {
    type(box(/Name/), 'Invented glue');
    choose(/Category/, 'Supplies');
    type(number(/How many/), '2');
  };
  afterEach(clearAdded);

  it('says that everything goes there, and returns to the place with what was added', async () => {
    const { posted } = renderPage(answers, fromPlace);
    expect(await screen.findByText('Everything goes in Garage')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Where' })).not.toBeInTheDocument();
    fill();
    addItem();

    await waitFor(() => expect(address()).toBe(place));
    expect(posted()).toEqual([{ kind: 'stock', name: 'Invented glue', categoryId: 'supplies', attributes: {}, quantity: 2, placeId: 'garage' }]);
    expect(peekAdded('garage')).toMatchObject({ pageId: 'garage', title: 'Added Invented glue', detail: 'In Garage.' });
  });

  it('lets the place be changed, and returns to where the thing went', async () => {
    const { posted } = renderPage(answers, fromPlace);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    // The picker takes the focus and lists the places at once.
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveFocus();
    fireEvent.click(await screen.findByRole('option', { name: 'Hillside house › Garage › Shelf 1' }));
    fill();
    addItem();

    await waitFor(() => expect(address()).toBe('/properties/h/places/gshelf'));
    expect(posted()[0]).toMatchObject({ placeId: 'gshelf' });
    expect(peekAdded('gshelf')).toMatchObject({ detail: 'In Shelf 1.' });
  });

  it('is undone by one server command with what the add created', async () => {
    const created = { productId: 'p1', lotId: 'l1', assetId: null, movementId: 'm1', createdProduct: true };
    const { host } = renderPage({ ...answers, 'POST /inventory/items': created, 'POST /inventory/items/undo': { productArchived: true } }, fromPlace);
    await screen.findByText('Everything goes in Garage');
    fill();
    addItem();
    await waitFor(() => expect(address()).toBe(place));

    await peekAdded('garage')!.undo();

    expect(host.requests.find((each) => each.path === '/inventory/items/undo')!.body).toEqual(created);
  });

  it('opened by its address, goes to the place after adding', async () => {
    renderPage(answers, ['/inventory/new?place=garage']);
    await screen.findByText('Everything goes in Garage');
    fill();
    addItem();

    await waitFor(() => expect(address()).toBe(place));
  });

  it('cancels back to the place, adding nothing', async () => {
    const { posted } = renderPage(answers, fromPlace);
    await screen.findByText('Everything goes in Garage');
    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }));

    expect(address()).toBe(place);
    expect(posted()).toEqual([]);
  });

  it('asks where when the place cannot be opened', async () => {
    const { posted } = renderPage(
      {
        'GET /places/garage': () => {
          throw createTestApiError(404, 'Place not found');
        },
      },
      fromPlace,
    );

    expect(await screen.findByText(/That place could not be opened/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Where' })).toBeInTheDocument();
    fill();
    addItem();
    await waitFor(() => expect(address()).toBe('/inventory/products/p1'));
    expect(posted()[0]).not.toHaveProperty('placeId');
  });
});
