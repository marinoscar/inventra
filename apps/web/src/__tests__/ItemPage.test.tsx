import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AssetPage } from '../pages/inventory/AssetPage';
import { ItemPage } from '../pages/inventory/ItemPage';
import { asset, bulb, closet, drill, lot, shelfB } from './itemFixtures';

const WRITER = ['inventory:read', 'inventory:write'];

function renderAt(path: string, answers: Record<string, unknown>, permissions = WRITER) {
  const responses = { 'GET /purchases': { items: [] }, 'GET /movements': { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 }, ...answers };
  const host = createTestPlatformHost({ permissions, responses });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="inventory/products/:id" element={<ItemPage />} />
          <Route path="inventory/assets/:id" element={<AssetPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const calls = () => host.requests.filter((r) => r.method !== 'GET').map((r) => ({ call: `${r.method} ${r.path}`, body: r.body }));
  return { host, calls };
}

const open = (product = bulb(), permissions = WRITER, extra: Record<string, unknown> = {}) =>
  renderAt('/inventory/products/bulb', { 'GET /products/bulb': product, ...extra }, permissions);

const edit = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
};

const archive = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
  return screen.getByRole('dialog');
};

describe('ItemPage', () => {
  it('shows the total and each lot with its place, state, dates and quantity', async () => {
    open();

    expect(await screen.findByRole('heading', { level: 1, name: 'LED bulb, E26, warm white' })).toBeInTheDocument();
    expect(screen.getByText('Lights a lamp. Lighting.')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('counted Dec 12, 2026')).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: 'Where they are' })).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Utility room, Shelf BHillside house4',
      'Hall closetHillside house. Opened. Expires Jun 30, 20282',
    ]);
  });

  it('says how each detail is known and what needs checking', async () => {
    open();
    const details = await screen.findByRole('region', { name: 'Details' });

    expect(within(details).getByText('8 W')).toBeInTheDocument();
    expect(within(details).getByText('2700 K')).toBeInTheDocument();
    expect(within(details).getByText('You said so')).toBeInTheDocument();
    expect(within(details).getByText('Suggested')).toBeInTheDocument();
    expect(within(details).getByText('Keep at least')).toBeInTheDocument();
  });

  it('does not list a used-up lot as somewhere they are', async () => {
    open(bulb({ lots: [lot({ id: 'l1', quantity: 0, place: shelfB }), lot({ id: 'l2', quantity: 2, place: closet })], totalQuantity: 2 }));

    const where = await screen.findByRole('region', { name: 'Where they are' });
    expect(within(where).getAllByRole('listitem')).toHaveLength(1);
    expect(within(where).queryByText('Utility room, Shelf B')).not.toBeInTheDocument();
  });

  it('says when a lot has no place yet', async () => {
    open(bulb({ lots: [lot({ id: 'l1', quantity: 1 })], totalQuantity: 1 }));

    expect(await screen.findByText('No place yet')).toBeInTheDocument();
  });

  it('warns that stock is hidden with the item, and keeps it on archive', async () => {
    const { calls } = open(bulb(), WRITER, { 'POST /products/bulb/archive?keepStock=true': {} });
    await screen.findByRole('heading', { level: 1 });
    const dialog = await archive();

    expect(within(dialog).getByText(/You still have 6/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(calls().map((c) => c.call)).toEqual(['POST /products/bulb/archive?keepStock=true']));
  });

  it('shows an archived item with its history, and restores it', async () => {
    const { calls } = open(bulb({ archivedAt: '2027-01-01T12:00:00.000Z' }), WRITER, { 'POST /products/bulb/restore': {} });

    expect(await screen.findByText(/Archived Jan 1, 2027/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Where they are' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(calls().map((c) => c.call)).toEqual(['POST /products/bulb/restore']));
  });

  it('saves only what was changed', async () => {
    const { calls } = open(bulb(), WRITER, { 'PATCH /products/bulb': bulb() });
    await screen.findByRole('heading', { level: 1 });
    edit();
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: 'LED bulb, dim' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(calls()).toEqual([{ call: 'PATCH /products/bulb', body: { updatedAt: bulb().updatedAt, name: 'LED bulb, dim' } }]),
    );
  });

  it('hides the editing controls from a reader', async () => {
    open(bulb(), ['inventory:read']);
    await screen.findByRole('heading', { level: 1 });

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
  });

  it('says an unknown item is not here', async () => {
    open(bulb(), WRITER, {
      'GET /products/bulb': () => {
        throw createTestApiError(404, 'Product not found');
      },
    });

    expect(await screen.findByText(/This item is not here/)).toBeInTheDocument();
  });

  it('says what failed and retries', async () => {
    let fail = true;
    open(bulb(), WRITER, {
      'GET /products/bulb': () => {
        if (fail) throw createTestApiError(500, 'The database is away');
        return bulb();
      },
    });

    expect(await screen.findByText('The database is away')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});

describe('AssetPage', () => {
  const answers = (over = {}) => ({ 'GET /assets/a1': asset(over), 'GET /products/drill': drill({ assets: [asset(over)] }) });

  it('shows where the one thing is and what is known of it', async () => {
    renderAt('/inventory/assets/a1', answers());

    expect(await screen.findByRole('heading', { level: 1, name: 'Invented drill' })).toBeInTheDocument();
    expect(screen.getByText('It is in')).toBeInTheDocument();
    expect(screen.getByText('SN-INVENTED-1')).toBeInTheDocument();
    expect(screen.getByText('Working')).toBeInTheDocument();
  });

  it('says there is no place yet', async () => {
    renderAt('/inventory/assets/a1', answers({ place: null }));

    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByText('No place yet').length).toBeGreaterThan(0);
  });

  it('shows one thing of an archived product as archived, and restores the product', async () => {
    const { calls } = renderAt('/inventory/assets/a1', {
      'GET /assets/a1': asset(),
      'GET /products/drill': drill({ archivedAt: '2027-01-01T12:00:00.000Z' }),
      'POST /products/drill/restore': {},
    });
    expect(await screen.findByText(/Archived Jan 1, 2027/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(calls().map((c) => c.call)).toEqual(['POST /products/drill/restore']));
  });

  it('edits its own fields and archives it', async () => {
    const { calls } = renderAt('/inventory/assets/a1', {
      ...answers(),
      'PATCH /assets/a1': asset(),
      'POST /assets/a1/archive': {},
    });
    await screen.findByRole('heading', { level: 1 });
    edit();
    let dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Serial number/ }), { target: { value: 'SN-2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await archive();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() =>
      expect(calls()).toEqual([
        { call: 'PATCH /assets/a1', body: { updatedAt: asset().updatedAt, serialNumber: 'SN-2' } },
        { call: 'POST /assets/a1/archive', body: undefined },
      ]),
    );
  });
});

describe('How to find it', () => {
  const words = () => bulb({ looks: 'Pear shaped, frosted', alsoCalled: ['globe', 'light'], labelText: 'E26 8W 2700K' });

  it('shows the words the item is found by', async () => {
    open(words());
    const card = within(await screen.findByRole('region', { name: 'How to find it' }));
    for (const text of ['Pear shaped, frosted', 'Lights a lamp', 'globe, light', 'E26 8W 2700K']) expect(card.getByText(text)).toBeInTheDocument();
  });

  it('saves only what changed, with updatedAt', async () => {
    const { calls } = open(words(), WRITER, { 'PATCH /products/bulb': words() });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit how to find it' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Looks like' }), { target: { value: 'Round and frosted' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Also called (separate with commas)' }), { target: { value: 'globe, lamp bulb' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls()).toEqual([
        { call: 'PATCH /products/bulb', body: { updatedAt: '2027-01-01T00:00:00.000Z', looks: 'Round and frosted', alsoCalled: ['globe', 'lamp bulb'] } },
      ]),
    );
  });

  it('says when someone else changed the item', async () => {
    open(words(), WRITER, {
      'PATCH /products/bulb': () => {
        throw createTestApiError(409, 'Changed', 'RECORD_CHANGED');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit how to find it' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Looks like' }), { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone changed this');
  });

  it('is read only without inventory:write, and on the screen of one tracked thing too', async () => {
    renderAt('/inventory/assets/a1', { 'GET /assets/a1': asset(), 'GET /products/drill': drill({ looks: 'Yellow and black' }) }, ['inventory:read']);
    expect(await screen.findByText('Yellow and black')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit how to find it' })).not.toBeInTheDocument();
  });
});
