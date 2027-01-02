import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { leaveAdded, type Added } from '../pages/inventory/added';
import { PropertiesPage } from '../pages/properties/PropertiesPage';
import { house, housePlaces, pageOf, place, responses } from './propertiesFixtures';

// "Add things" on a place and on a property.

const WRITER = ['places:read', 'places:write', 'inventory:read', 'inventory:write', 'capture:use'];
const VIEWER = ['places:read', 'inventory:read'];
const here = {
  'GET /inventory?placeId=garage&page=1&pageSize=100': pageOf([]),
  'GET /inventory?placeId=garage&includeSubPlaces=true&page=1&pageSize=20': pageOf([]),
  'GET /evidence?placeId=garage&pageSize=100': pageOf([]),
};

function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="address">{location.pathname + location.search}</div>
      <button type="button" onClick={() => navigate(-1)}>
        browser back
      </button>
    </>
  );
}

function renderAt(path: string, { permissions = WRITER, ai = true, answers = {} as Record<string, unknown> } = {}) {
  const host = createTestPlatformHost({ permissions, features: { ai }, responses: { ...responses, ...here, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="properties" element={<PropertiesPage />}>
            <Route path=":propertyId" element={null} />
            <Route path=":propertyId/places/:placeId" element={null} />
          </Route>
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

const GARAGE = '/properties/h/places/garage';
const address = () => screen.getByTestId('address').textContent;
const addThings = () => screen.findByRole('button', { name: 'Add things' });

/** What a keyboard does: focus the control, then press it. */
async function openPanel(name = 'Add to Garage') {
  const button = await addThings();
  button.focus();
  fireEvent.click(button);
  return { button, dialog: await screen.findByRole('dialog', { name }) };
}

const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('Add things on a place', () => {
  it('offers photos and by hand, each into this place', async () => {
    renderAt(GARAGE);
    const { dialog } = await openPanel();

    expect(within(dialog).getByRole('link', { name: 'Photos' })).toHaveAttribute('href', '/capture?place=garage');
    expect(within(dialog).getByRole('link', { name: 'By hand' })).toHaveAttribute('href', '/inventory/new?place=garage');
    expect(within(dialog).queryByRole('link', { name: 'A receipt' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add things', hidden: true })).toHaveLength(1);
  });

  it('opens by keyboard and closes with Escape, returning the focus to the button', async () => {
    renderAt(GARAGE);
    const { button, dialog } = await openPanel();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    await closed();
    expect(button).toHaveFocus();
    expect(address()).toBe(GARAGE);
  });

  it('closes with the back button, staying on the place', async () => {
    renderAt(GARAGE);
    await openPanel();

    fireEvent.click(screen.getByRole('button', { name: 'browser back', hidden: true }));

    await closed();
    expect(address()).toBe(GARAGE);
  });

  it('closes with a tap outside and with Close, and opens again', async () => {
    renderAt(GARAGE);
    await openPanel();
    const backdrop = document.querySelector('.MuiBackdrop-root')!;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    await closed();

    const { dialog } = await openPanel();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await closed();
    expect(address()).toBe(GARAGE);
  });

  it('goes to the chosen way, and Back from there finds the place with no panel', async () => {
    renderAt(GARAGE);
    const { dialog } = await openPanel();
    fireEvent.click(within(dialog).getByRole('link', { name: 'By hand' }));
    expect(address()).toBe('/inventory/new?place=garage');

    fireEvent.click(screen.getByRole('button', { name: 'browser back' }));

    expect(address()).toBe(GARAGE);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('leaves only By hand with AI off', async () => {
    renderAt(GARAGE, { ai: false });
    const { dialog } = await openPanel();

    expect(within(dialog).getByRole('link', { name: 'By hand' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: 'Photos' })).not.toBeInTheDocument();
  });

  it('shows no button to someone who can only look', async () => {
    renderAt(GARAGE, { permissions: VIEWER });

    await screen.findByRole('region', { name: 'Garage' });
    expect(screen.queryByRole('button', { name: 'Add things' })).not.toBeInTheDocument();
  });

  it('shows no button on an archived place', async () => {
    const attic = place({ id: 'attic', name: 'Attic', path: ['Attic'], archivedAt: '2027-01-01T00:00:00.000Z' });
    renderAt('/properties/h/places/attic', { answers: { 'GET /properties/h/places': [...housePlaces, attic] } });

    await screen.findByRole('region', { name: 'Attic' });
    expect(screen.queryByRole('button', { name: 'Add things' })).not.toBeInTheDocument();
  });

  it('is fixed above the navigation on a phone, with the panel as a sheet', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    renderAt(GARAGE);

    expect(getComputedStyle(await addThings()).position).toBe('fixed');
    const { dialog } = await openPanel();
    expect(dialog).toHaveClass('MuiDrawer-paper');
    vi.unstubAllGlobals();
  });
});

describe('Add things on a property', () => {
  it('asks which of its top places, then offers the ways into it', async () => {
    renderAt('/properties/h');
    const { dialog } = await openPanel('Add to Hillside house');

    const places = within(within(dialog).getByRole('list', { name: 'Which place' }));
    expect(places.getAllByRole('button').map((each) => each.textContent)).toEqual(['Pantry', 'Garage']);
    fireEvent.click(places.getByRole('button', { name: 'Garage' }));

    expect(screen.getByRole('dialog', { name: 'Add to Garage' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'By hand' })).toHaveAttribute('href', '/inventory/new?place=garage');
    expect(screen.getByRole('link', { name: 'Photos' })).toHaveFocus();
  });

  it('adds straight to the only top place', async () => {
    renderAt('/properties/h', { answers: { 'GET /properties/h/places': [housePlaces[0], housePlaces[1]] } });
    await openPanel('Add to Pantry');
  });

  it('has no button while the property has no place', async () => {
    renderAt('/properties/h', { answers: { 'GET /properties/h/places': [] } });

    await screen.findByRole('heading', { level: 1, name: house.name });
    await screen.findByText(/No places yet/);
    expect(screen.queryByRole('button', { name: 'Add things' })).not.toBeInTheDocument();
  });
});

describe('Back on the place after adding', () => {
  const added: Added = {
    productId: 'p1',
    lotId: 'l1',
    assetId: null,
    name: 'Invented glue',
    placeName: 'Garage',
    pageId: 'garage',
    newItem: true,
  };
  const received = { id: 'm1', kind: 'receive', undoesId: null, undoneById: null, lines: [{ lotId: 'l1' }] };
  const answers = {
    'GET /movements?productId=p1&page=1&pageSize=10': pageOf([received]),
    'POST /movements/m1/undo': { movement: {}, lots: [], total: 0 },
    'GET /products/p1': { id: 'p1', totalQuantity: 0, assets: [] },
    'POST /products/p1/archive': {},
  };
  const posts = (host: ReturnType<typeof renderAt>) => host.requests.filter((r) => r.method === 'POST').map((r) => r.path);

  it('says what was added, and Undo takes back the entry and the new empty item', async () => {
    leaveAdded(added);
    const host = renderAt(GARAGE, { answers });

    expect(await screen.findByText('Added Invented glue')).toBeInTheDocument();
    expect(screen.getByText('In Garage.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('Undone.')).toBeInTheDocument();
    expect(posts(host)).toEqual(['/movements/m1/undo', '/products/p1/archive']);
  });

  it('keeps an item that was already here, or that holds something else by now', async () => {
    leaveAdded({ ...added, newItem: false });
    const host = renderAt(GARAGE, { answers });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    await screen.findByText('Undone.');
    expect(posts(host)).toEqual(['/movements/m1/undo']);
  });

  it('archives one thing you track, which has no entry to undo', async () => {
    leaveAdded({ ...added, lotId: null, assetId: 'a1' });
    const host = renderAt(GARAGE, { answers: { ...answers, 'POST /assets/a1/archive': {} } });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    await screen.findByText('Undone.');
    expect(posts(host)).toEqual(['/assets/a1/archive', '/products/p1/archive']);
  });
});
