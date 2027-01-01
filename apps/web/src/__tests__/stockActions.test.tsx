import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AssetPage } from '../pages/inventory/AssetPage';
import { ItemPage } from '../pages/inventory/ItemPage';
import { PlaceContents } from '../pages/properties/PlaceContents';
import { asset, bulb, closet, drill, history, line, lot, movement, shelfB } from './itemFixtures';
import { pageOf, place, responses } from './propertiesFixtures';

// The actions of #26: each dialog with success and undo, refusal and offline.
// A "tap" is counted for every click or choice a person has to make.

const WRITER = ['inventory:read', 'inventory:write', 'places:read'];

let taps = 0;
const tap = (element: HTMLElement) => {
  taps += 1;
  fireEvent.click(element);
};
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole('button', { name });

const pantry = place({ id: 'pantry', name: 'Pantry', path: ['Pantry'] });

/** The server after it recorded: the lots as they are now, and the total. */
const answer = (quantity: number, lots = [{ ...lot({ id: 'l2', quantity: 1, place: closet }), productId: 'bulb' }], total: number | null = 5, over = {}) => ({
  movement: movement({ id: 'new', quantity, ...over }),
  lots,
  total,
});

const offline = () => {
  throw new TypeError('Failed to fetch');
};
const refuse = (code: string, message: string, details?: unknown) => () => {
  throw createTestApiError(409, message, code, details);
};

function render_(path: string, answers: Record<string, unknown>, permissions = WRITER, element?: React.ReactElement) {
  const host = createTestPlatformHost({
    permissions,
    responses: { ...responses, 'GET /movements': history([]), 'GET /products/bulb': bulb(), ...answers },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="inventory/products/:id" element={<ItemPage />} />
          <Route path="inventory/assets/:id" element={<AssetPage />} />
          <Route path="here" element={element} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const posts = () => host.requests.filter((r) => r.method === 'POST').map((r) => ({ path: r.path, body: r.body, key: r.headers?.['Idempotency-Key'] }));
  return { host, posts };
}

const item = async (answers: Record<string, unknown> = {}, permissions = WRITER) => {
  const rendered = render_('/inventory/products/bulb', answers, permissions);
  await screen.findByRole('heading', { level: 1 });
  taps = 0;
  return rendered;
};

const dialog = () => screen.getByRole('dialog');
const message = () => screen.findByRole('status');

beforeEach(() => {
  taps = 0;
});

describe('Use', () => {
  it('takes two taps, from the open lot, and shows the server balance with Undo', async () => {
    const { posts } = await item({ 'POST /movements/use': answer(1), 'POST /movements/new/undo': answer(1, [], 6) });

    tap(button('Use'));
    // The open one, which expires first.
    expect(within(dialog()).getByRole('combobox', { name: 'From' })).toHaveTextContent('Hall closet (2)');
    expect(within(dialog()).getByText('Picked first: it is open.')).toBeInTheDocument();
    expect(within(dialog()).getByText('Hall closet goes from 2 to 1.')).toBeInTheDocument();
    tap(button('Use 1', dialog()));

    const said = await message();
    expect(taps).toBe(2);
    expect(said).toHaveTextContent('Used 1. 5 left.');
    expect(said).toHaveTextContent('Hall closet has 1');
    expect(posts()).toEqual([{ path: '/movements/use', body: { lotId: 'l2', quantity: 1 }, key: expect.any(String) }]);

    fireEvent.click(button('Undo', said));
    expect(await screen.findByText('Undone. 6 in total.')).toBeInTheDocument();
    expect(posts()[1]!.path).toBe('/movements/new/undo');
    expect(posts()[1]!.key).not.toBe(posts()[0]!.key);
  });

  it('records a double tap once', async () => {
    const { posts } = await item({ 'POST /movements/use': () => new Promise(() => {}) });
    tap(button('Use'));
    const send = button('Use 1', dialog());

    fireEvent.click(send);
    fireEvent.click(send);

    expect(posts()).toHaveLength(1);
  });

  it('says what is there when there is not enough', async () => {
    await item({ 'POST /movements/use': refuse('NOT_ENOUGH_STOCK', 'Not enough', { available: 1 }) });
    tap(button('Use'));
    fireEvent.click(button('One more', dialog()));
    fireEvent.click(button('Use 2', dialog()));

    expect(await screen.findByText('Not enough. There are 1 there now.')).toBeInTheDocument();
    expect(within(dialog()).getByRole('combobox', { name: 'From' })).toHaveTextContent('Hall closet (1)');
  });

  it('keeps the form and the key when offline', async () => {
    const { posts } = await item({ 'POST /movements/use': offline });
    tap(button('Use'));
    fireEvent.click(button('Use 1', dialog()));
    await screen.findByText(/Could not reach the server/);
    fireEvent.click(button('Use 1', dialog()));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]!.key).toBe(posts()[0]!.key);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('takes the message away after ten seconds', async () => {
    await item({ 'POST /movements/use': answer(1) });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    tap(button('Use'));
    fireEvent.click(button('Use 1', dialog()));
    await message();

    await act(() => vi.advanceTimersByTimeAsync(9_000));
    expect(screen.getByRole('status')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    vi.useRealTimers();
  });
});

describe('Add', () => {
  it('takes two taps, into the usual place, with Undo', async () => {
    const { posts } = await item({
      'POST /movements/receive': answer(1, [{ ...lot({ id: 'l3', quantity: 1, place: closet }), productId: 'bulb' }], 7, { lines: [line({ lotId: 'l3' })] }),
    });

    tap(button('Add'));
    tap(button('Add 1', dialog()));

    const said = await message();
    expect(taps).toBe(2);
    expect(said).toHaveTextContent('Added 1. 7 in total.');
    expect(said).toHaveTextContent('Hall closet has 1');
    expect(button('Undo', said)).toBeInTheDocument();
    expect(posts()[0]!.body).toEqual({ productId: 'bulb', placeId: 'closet', quantity: 1 });
  });

  it('shows a refusal, and that the server could not be reached', async () => {
    let fail: () => never = refuse('PLACE_ARCHIVED', 'That place is archived');
    await item({ 'POST /movements/receive': () => fail() });
    tap(button('Add'));
    fireEvent.click(button('Add 1', dialog()));
    expect(await screen.findByText('That place is archived')).toBeInTheDocument();

    fail = offline;
    fireEvent.click(button('Add 1', dialog()));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
  });
});

describe('Move', () => {
  const open = async (answers: Record<string, unknown>) => {
    const rendered = await item(answers);
    tap(button('Move'));
    // The places are listed as soon as the form opens.
    const option = await screen.findByRole('option', { name: 'Hillside house › Pantry' });
    return { ...rendered, option };
  };

  it('takes three taps, moves all of the lot and says the total stays', async () => {
    const moved = answer(2, [], 6, { kind: 'move', lines: [line({ delta: 2, balanceAfter: 2, toPlace: { ...closet, id: 'pantry', path: ['Pantry'] } })] });
    const { posts, option } = await open({ 'POST /movements/move': moved });

    tap(option);
    expect(within(dialog()).getByText('The total stays 6.')).toBeInTheDocument();
    tap(button('Move 2', dialog()));

    const said = await message();
    expect(taps).toBe(3);
    expect(said).toHaveTextContent('Moved 2 to Pantry. 6 in total.');
    expect(said).toHaveTextContent('Pantry has 2');
    expect(button('Undo', said)).toBeInTheDocument();
    expect(posts()[0]!.body).toEqual({ lotId: 'l2', toPlaceId: 'pantry', quantity: 2 });
  });

  it('shows a refusal, and that the server could not be reached', async () => {
    let fail: () => never = refuse('NOT_ENOUGH_STOCK', 'Not enough', { available: 1 });
    const { option } = await open({ 'POST /movements/move': () => fail() });
    tap(option);
    fireEvent.click(button('Move 2', dialog()));
    expect(await screen.findByText('Not enough. There are 1 there now.')).toBeInTheDocument();

    fail = offline;
    fireEvent.click(button('Move 1', dialog()));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
  });
});

describe('Fix count', () => {
  it('takes two taps and typing, and shows the difference first', async () => {
    const { posts } = await item({ 'POST /movements/adjust': answer(1, undefined, 5, { kind: 'adjust' }) });

    tap(button('Fix count'));
    fireEvent.change(within(dialog()).getByRole('spinbutton', { name: 'You counted' }), { target: { value: '1' } });
    expect(within(dialog()).getByText('Recorded as a correction of 1 less. Nothing is overwritten.')).toBeInTheDocument();
    tap(button('Save count', dialog()));

    const said = await message();
    expect(taps).toBe(2);
    expect(said).toHaveTextContent('Count saved. 5 in total.');
    expect(said).toHaveTextContent('Hall closet has 1');
    expect(button('Undo', said)).toBeInTheDocument();
    expect(posts()[0]!.body).toEqual({ lotId: 'l2', countedQuantity: 1 });
  });

  it('shows a refusal, and that the server could not be reached', async () => {
    let fail: () => never = refuse('CONFLICT', 'Somebody else is counting');
    await item({ 'POST /movements/adjust': () => fail() });
    tap(button('Fix count'));
    fireEvent.click(button('Save count', dialog()));
    expect(await screen.findByText('Somebody else is counting')).toBeInTheDocument();

    fail = offline;
    fireEvent.click(button('Save count', dialog()));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
  });
});

describe('on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens a sheet from the bottom, with Fix count in the menu, in three taps', async () => {
    await item({ 'POST /movements/adjust': answer(1) });
    expect(screen.queryByRole('button', { name: 'Fix count' })).not.toBeInTheDocument();

    tap(button('More actions'));
    tap(screen.getByRole('menuitem', { name: 'Fix count' }));
    expect((await screen.findByRole('dialog', { name: 'Fix count' })).closest('.MuiDrawer-root')).not.toBeNull();
    tap(button('Save count', dialog()));

    await message();
    expect(taps).toBe(3);
  });
});

describe('a viewer', () => {
  it('sees no action buttons', async () => {
    await item({}, ['inventory:read']);

    for (const name of ['Use', 'Add', 'Move', 'Fix count', 'More actions']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

describe('a tracked thing', () => {
  const answers = { 'GET /assets/a1': asset(), 'GET /products/drill': drill() };
  const open = async (more: Record<string, unknown>) => {
    const rendered = render_('/inventory/assets/a1', { ...answers, ...more });
    await screen.findByRole('heading', { level: 1 });
    taps = 0;
    return rendered;
  };

  it('is moved whole in three taps', async () => {
    const { posts } = await open({
      'POST /movements/move': answer(1, [], null, { kind: 'move', lines: [line({ assetId: 'a1', lotId: null, delta: 0, toPlace: shelfB })] }),
    });

    tap(button('Move'));
    tap(await screen.findByRole('option', { name: 'Hillside house › Pantry' }));
    tap(button('Move', dialog()));

    expect(await message()).toHaveTextContent('Moved to Utility room, Shelf B.');
    expect(taps).toBe(3);
    expect(posts()[0]!.body).toEqual({ assetId: 'a1', toPlaceId: 'pantry' });
  });

  it('is got rid of in three taps, with Undo', async () => {
    const { posts } = await open({ 'POST /movements/dispose': answer(1, [], null, { kind: 'dispose' }) });

    tap(button('More actions'));
    tap(screen.getByRole('menuitem', { name: 'Get rid of' }));
    tap(button('Get rid of it', dialog()));

    const said = await message();
    expect(taps).toBe(3);
    expect(button('Undo', said)).toBeInTheDocument();
    expect(posts()[0]!.body).toEqual({ assetId: 'a1', reason: 'Thrown away' });
  });
});

describe('what is in a place', () => {
  const row = (over: object) => ({
    productId: 'bulb',
    assetId: null,
    name: 'LED bulb',
    category: null,
    kind: 'stock',
    totalQuantity: 6,
    unit: 'each',
    low: false,
    places: [{ id: 'pantry', path: [], quantity: 2 }],
    unplacedQuantity: 0,
    nextExpiry: null,
    lastConfirmedAt: null,
    ...over,
  });
  const listing = pageOf([row({}), row({ productId: 'x', name: 'Deeper thing', places: [{ id: 'rack', path: [], quantity: 1 }] })]);
  const inPantry = bulb({ lots: [lot({ id: 'p1', quantity: 2, place: { ...closet, id: 'pantry', path: ['Pantry'] } }), lot({ id: 'l1', quantity: 4, place: shelfB })] });

  const open = async (more: Record<string, unknown> = {}, permissions = WRITER) => {
    const rendered = render_('/here', { 'GET /inventory': listing, 'GET /products/bulb': inPantry, ...more }, permissions, <PlaceContents place={pantry} archived={false} />);
    await screen.findByRole('link', { name: 'LED bulb' });
    taps = 0;
    return rendered;
  };

  it('lists only what is directly there, and uses from this place in three taps', async () => {
    const { posts } = await open({ 'POST /movements/use': answer(1) });
    expect(screen.queryByText('Deeper thing')).not.toBeInTheDocument();

    tap(button('Actions for LED bulb'));
    tap(screen.getByRole('menuitem', { name: 'Use' }));
    await screen.findByRole('dialog');
    tap(button('Use 1', dialog()));

    await message();
    expect(taps).toBe(3);
    expect(posts()[0]!.body).toEqual({ lotId: 'p1', quantity: 1 });
  });

  it('moves everything to another place in three taps, with Undo', async () => {
    const { posts } = await open({ 'POST /movements/move-all': answer(2, [], null, { kind: 'move', lines: [line({ toPlace: shelfB })] }) });

    tap(button('Move everything'));
    tap(await screen.findByRole('option', { name: 'Hillside house › Garage' }));
    tap(button('Move everything', dialog()));

    const said = await message();
    expect(taps).toBe(3);
    expect(said).toHaveTextContent('Moved everything to Utility room, Shelf B.');
    expect(button('Undo', said)).toBeInTheDocument();
    expect(posts()[0]!.body).toEqual({ fromPlaceId: 'pantry', toPlaceId: 'garage' });
  });

  it('shows a refusal, and that the server could not be reached', async () => {
    let fail: () => never = refuse('NOTHING_TO_MOVE', 'Nothing there');
    await open({ 'POST /movements/move-all': () => fail() });
    tap(button('Move everything'));
    tap(await screen.findByRole('option', { name: 'Hillside house › Garage' }));
    fireEvent.click(button('Move everything', dialog()));
    expect(await screen.findByText('There is nothing there to move.')).toBeInTheDocument();

    fail = offline;
    fireEvent.click(button('Move everything', dialog()));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
  });

  it('says what failed, retries, and says when nothing is there', async () => {
    let fail = true;
    render_(
      '/here',
      {
        'GET /inventory': () => {
          if (fail) throw createTestApiError(500, 'The database is away');
          return pageOf([]);
        },
      },
      WRITER,
      <PlaceContents place={pantry} archived={false} />,
    );
    expect(await screen.findByText('The database is away')).toBeInTheDocument();
    fail = false;
    fireEvent.click(button('Retry'));

    expect(await screen.findByText(/Nothing is kept directly here/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move everything' })).not.toBeInTheDocument();
  });

  it('shows a viewer the things and no actions', async () => {
    await open({}, ['inventory:read', 'places:read']);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
