import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { leaveAdded, type Added } from '../pages/inventory/added';
import { PropertiesPage } from '../pages/properties/PropertiesPage';
import { batch, toReview } from './reviewFixtures';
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
  const added = (undo: Added['undo']): Added => ({ pageId: 'garage', title: 'Added Invented glue', detail: 'In Garage.', undone: 'Invented glue was taken out again.', undo });

  it('says what was added, and Undo asks the server to take it back', async () => {
    const undo = vi.fn(() => Promise.resolve());
    leaveAdded(added(undo));
    renderAt(GARAGE);

    expect(await screen.findByText('Added Invented glue')).toBeInTheDocument();
    expect(screen.getByText('In Garage.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('Undone.')).toBeInTheDocument();
    expect(screen.getByText('Invented glue was taken out again.')).toBeInTheDocument();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('says why when the server will not undo it', async () => {
    leaveAdded(added(() => Promise.reject(createTestApiError(409, 'Something changed since.', 'UNDO_NOT_POSSIBLE'))));
    renderAt(GARAGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('Something changed since.')).toBeInTheDocument();
  });
});

describe('What waits for a place', () => {
  const batches = (...open: number[]) =>
    toReview(open.map((n, i) => batch(`b${i}`, { counts: { total: n, open: n, ready: n, questions: 0, accepted: 0, alreadyHere: 0 } })));
  const asking = 'GET /captures/to-review?page=1&pageSize=100&placeId=garage';

  it('says how many things wait and opens the one batch', async () => {
    renderAt(GARAGE, { answers: { [asking]: batches(12) } });

    expect(await screen.findByRole('link', { name: '12 to review' })).toHaveAttribute('href', '/capture/b0');
  });

  it('opens the list for this place when several batches wait', async () => {
    renderAt(GARAGE, { answers: { [asking]: batches(5, 7) } });

    expect(await screen.findByRole('link', { name: '12 to review' })).toHaveAttribute('href', '/review?placeId=garage');
  });

  it.each([
    [{ section: 'working' }, 'Photos being read'],
    [{ section: 'working', waiting: true }, 'Photos waiting'],
    [{ section: 'needs_hand' }, 'Photos need a hand'],
    [{ section: 'ready', purpose: 'place' }, 'Place to review'],
  ] as const)('says why nothing is counted yet: %o', async (over, words) => {
    const none = batch('b0', { ...over, counts: { total: 0, open: 0, ready: 0, questions: 0, accepted: 0, alreadyHere: 0 } });
    renderAt(GARAGE, { answers: { [asking]: toReview([none]) } });

    expect(await screen.findByRole('link', { name: words })).toHaveAttribute('href', '/capture/b0');
  });

  it('says nothing when nothing waits', async () => {
    renderAt(GARAGE, { answers: { [asking]: batches() } });

    await screen.findByRole('region', { name: 'Garage' });
    expect(screen.queryByRole('link', { name: /to review/ })).not.toBeInTheDocument();
  });
});

describe('A place on a phone', () => {
  it('shows its things before what can be done to it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    renderAt(GARAGE);

    const things = await screen.findByRole('region', { name: 'Things here' });
    const actions = screen.getByRole('group', { name: 'Place actions' });
    expect(things.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
