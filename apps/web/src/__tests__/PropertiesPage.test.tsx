import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { PropertiesPage } from '../pages/properties/PropertiesPage';
import { evidence } from './pictureFixtures';
import { cabin, house, housePlaces, pageOf, place, responses } from './propertiesFixtures';

const WRITER = ['places:read', 'places:write'];

function Address() {
  return <div data-testid="address">{useLocation().pathname}</div>;
}

function renderPage({ path = '/properties', permissions = WRITER, answers = {} as Record<string, unknown> } = {}) {
  const host = createTestPlatformHost({ permissions, responses: { ...responses, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="properties" element={<PropertiesPage />}>
            <Route path=":propertyId" element={null} />
            <Route path=":propertyId/places/:placeId" element={null} />
          </Route>
        </Routes>
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const calls = () => host.requests.filter((request) => request.method !== 'GET').map((r) => ({ call: `${r.method} ${r.path}`, body: r.body }));
  return { host, calls };
}

const address = () => screen.getByTestId('address').textContent;
const item = (name: string) => screen.getByRole('treeitem', { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

describe('PropertiesPage', () => {
  it("reloads the place after a file is added to it, for its main picture", async () => {
    const empty = pageOf([]);
    const { host } = renderPage({
      path: '/properties/h/places/pantry',
      permissions: [...WRITER, 'inventory:read', 'inventory:write'],
      answers: {
        'GET /inventory?placeId=pantry&includeSubPlaces=true&page=1&pageSize=20': empty,
        'GET /evidence?placeId=pantry&pageSize=100': empty,
        'GET /evidence?page=1&pageSize=40': pageOf([evidence('label')]),
        'POST /evidence/label/links': {},
      },
    });
    const loads = () => host.requests.filter((r) => r.method === 'GET' && r.path.startsWith('/properties/h/places')).length;
    const card = await screen.findByRole('region', { name: 'Photos and documents' });
    fireEvent.click(await within(card).findByRole('button', { name: 'Add a photo or document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add photo or document' });
    const before = loads();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Already stored' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Invented label' }));

    await waitFor(() => expect(loads()).toBeGreaterThan(before));
  });

  it('shows a loading state', () => {
    renderPage({ answers: { 'GET /properties?archived=false&page=1&pageSize=100': () => new Promise(() => {}) } });

    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeInTheDocument();
  });

  it('says what to do first when there is no property, and adds one', async () => {
    const empty = { 'GET /properties?archived=false&page=1&pageSize=100': pageOf([]), 'POST /properties': house };
    const { calls } = renderPage({ answers: empty });

    expect(await screen.findByText(/Add your first property/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: ' Hillside house ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add property' }));

    await waitFor(() => expect(address()).toBe('/properties/h'));
    expect(calls()).toEqual([{ call: 'POST /properties', body: { name: 'Hillside house', kind: 'home' } }]);
  });

  it('says what failed and retries', async () => {
    let fail = true;
    renderPage({
      answers: {
        'GET /properties?archived=false&page=1&pageSize=100': () => {
          if (fail) throw createTestApiError(500, 'The database is away');
          return pageOf([house]);
        },
      },
    });

    expect(await screen.findByText('The database is away')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Hillside house' })).toBeInTheDocument();
  });

  it('retries a failed list of places', async () => {
    let fail = true;
    renderPage({
      answers: {
        'GET /properties/h/places': () => {
          if (fail) throw createTestApiError(500, 'No places today');
          return housePlaces;
        },
      },
    });

    expect(await screen.findByText('No places today')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('tree', { name: 'Places' })).toBeInTheDocument();
  });

  it('opens the first property with its tabs, count and three levels of places', async () => {
    renderPage();

    await screen.findByRole('tree', { name: 'Places' });
    expect(address()).toBe('/properties/h');
    expect(screen.getByText('Home. 5 places.')).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Properties' }));
    expect(tabs.getByRole('link', { name: 'Hillside house' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Lake cabin' })).toHaveAttribute('href', '/properties/c');
    expect(screen.getAllByRole('treeitem').map((row) => [row.getAttribute('aria-label'), row.getAttribute('aria-level')])).toEqual([
      ['Hillside house', '1'],
      ['Pantry', '2'],
      ['Rack', '3'],
      ['Shelf 1', '4'],
      ['Garage', '2'],
      ['Shelf 1', '3'],
    ]);
  });

  it('opens a place from its address, with path, counts and actions', async () => {
    renderPage({ path: '/properties/h/places/rack' });

    const detail = within(await screen.findByRole('region', { name: 'Rack' }));
    expect(detail.getByRole('link', { name: 'Pantry' })).toHaveAttribute('href', '/properties/h/places/pantry');
    expect(detail.getByText('Furniture. 1 place inside.')).toBeInTheDocument();
    expect(item('Rack')).toHaveAttribute('aria-selected', 'true');
  });

  it('says when the place in the address is gone', async () => {
    renderPage({ path: '/properties/h/places/nothing' });

    expect(await screen.findByText(/This place is not here/)).toBeInTheDocument();
  });

  it('is read-only for a viewer', async () => {
    renderPage({ path: '/properties/h/places/rack', permissions: ['places:read'] });

    await screen.findByRole('region', { name: 'Rack' });
    for (const name of [/Add place/, 'Add property', 'Edit property', 'Archive property', 'Edit', 'Move', 'Archive', 'Delete']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('works by keyboard: arrows, Enter and Escape', async () => {
    renderPage();
    await screen.findByRole('tree');

    item('Hillside house').focus();
    press('ArrowDown');
    expect(item('Pantry')).toHaveFocus();
    press('ArrowLeft');
    expect(item('Pantry')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('treeitem', { name: 'Rack' })).not.toBeInTheDocument();
    press('ArrowRight');
    press('ArrowRight');
    expect(item('Rack')).toHaveFocus();
    press('Enter');
    expect(address()).toBe('/properties/h/places/rack');
    press('Escape');
    expect(address()).toBe('/properties/h/places/pantry');
    expect(item('Pantry')).toHaveFocus();
    press('End');
    press('ArrowUp');
    expect(item('Garage')).toHaveFocus();
    press('Home');
    expect(item('Hillside house')).toHaveFocus();
  });

  it('adds a place inside and renames one', async () => {
    const { calls } = renderPage({
      path: '/properties/h/places/rack',
      answers: { 'POST /places': place({ id: 'box', name: 'Box', path: ['Box'] }), 'PATCH /places/rack': housePlaces[1] },
    });
    await screen.findByRole('region', { name: 'Rack' });

    fireEvent.click(screen.getByRole('button', { name: 'Add place inside' }));
    let dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: 'Box' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add place' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // The page stays hidden from roles until the closed dialog has finished leaving.
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: 'Tall rack' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(calls()).toEqual([
      { call: 'POST /places', body: { propertyId: 'h', parentId: 'rack', name: 'Box', kind: 'shelf' } },
      { call: 'PATCH /places/rack', body: { name: 'Tall rack', kind: 'furniture', description: null, extraDetails: [] } },
    ]);
  });

  it('moves a place to another property, never into itself', async () => {
    const moved = { ...housePlaces[1]!, propertyId: 'c', parentId: null };
    const { calls } = renderPage({
      path: '/properties/h/places/rack',
      answers: { 'POST /places/rack/move': moved, 'GET /properties/c/places': [moved] },
    });
    await screen.findByRole('region', { name: 'Rack' });

    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    const input = within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Move to' });
    fireEvent.mouseDown(input);
    await screen.findByRole('option', { name: 'Lake cabin' });
    expect(screen.getByRole('option', { name: 'Hillside house › Pantry › Rack' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: 'Hillside house › Pantry › Rack › Shelf 1' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('option', { name: 'Lake cabin' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move' }));

    await waitFor(() => expect(address()).toBe('/properties/c/places/rack'));
    expect(calls()).toEqual([{ call: 'POST /places/rack/move', body: { parentId: null, propertyId: 'c' } }]);
  });

  it('says what is still inside when a delete is refused', async () => {
    renderPage({
      path: '/properties/h/places/pantry',
      answers: {
        'DELETE /places/pantry': () => {
          throw createTestApiError(409, 'Not empty', 'PLACE_NOT_EMPTY', { places: 1, lots: 0, assets: 2 });
        },
      },
    });
    await screen.findByRole('region', { name: 'Pantry' });

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('This place is not empty, so it was not deleted. Still inside: 1 place, 2 assets.')).toBeInTheDocument();
    expect(address()).toBe('/properties/h/places/pantry');
  });

  it('deletes an empty place and goes up', async () => {
    renderPage({ path: '/properties/h/places/shelf', answers: { 'DELETE /places/shelf': undefined } });
    await screen.findByRole('region', { name: 'Shelf 1' });

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(address()).toBe('/properties/h/places/rack'));
  });

  it('archives a place', async () => {
    const { calls } = renderPage({ path: '/properties/h/places/garage', answers: { 'POST /places/garage/archive': housePlaces[3] } });
    await screen.findByRole('region', { name: 'Garage' });

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls()).toEqual([{ call: 'POST /places/garage/archive', body: undefined }]);
  });

  it('hides archived places until asked, and restores them', async () => {
    const attic = place({ id: 'attic', name: 'Attic', path: ['Attic'], archivedAt: '2027-01-01T00:00:00.000Z' });
    const { calls } = renderPage({ answers: { 'GET /properties/h/places': [...housePlaces, attic], 'POST /places/attic/restore': attic } });
    await screen.findByRole('tree');
    expect(screen.queryByRole('treeitem', { name: 'Attic, archived' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Show archived' }));
    fireEvent.click(item('Attic, archived'));
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(calls()).toEqual([{ call: 'POST /places/attic/restore', body: undefined }]));
  });

  it('keeps the open property when a reload for the one just left finishes late', async () => {
    const attic = place({ id: 'attic', name: 'Attic', path: ['Attic'], archivedAt: '2027-01-01T00:00:00.000Z' });
    let finish = (_value: unknown) => {};
    const { host } = renderPage({
      path: '/properties/h/places/attic',
      answers: {
        'GET /properties/h/places': [...housePlaces, attic],
        'POST /places/attic/restore': () => new Promise((resolve) => (finish = resolve)),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    fireEvent.click(screen.getByRole('link', { name: 'Lake cabin' }));
    await screen.findByRole('treeitem', { name: 'Loft' });

    const loads = () => host.requests.filter((request) => request.method === 'GET').length;
    const before = loads();
    finish(attic);
    // The property lists reload; the places of the property left behind do not.
    await waitFor(() => expect(loads()).toBe(before + 2));
    expect(screen.getByRole('treeitem', { name: 'Loft' })).toBeInTheDocument();
  });

  it('shows archived properties when asked, and restores one', async () => {
    const old = { ...cabin, id: 'o', name: 'Old shed', archivedAt: '2027-01-01T00:00:00.000Z' };
    const { calls } = renderPage({
      answers: {
        'GET /properties?archived=true&page=1&pageSize=100': pageOf([old]),
        'GET /properties/o/places': [],
        'POST /properties/o/restore': old,
      },
    });
    await screen.findByRole('tree');
    expect(screen.queryByRole('link', { name: 'Old shed (archived)' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Show archived' }));
    fireEvent.click(screen.getByRole('link', { name: 'Old shed (archived)' }));
    expect(await screen.findByText('This property is archived.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add place' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore property' }));

    await waitFor(() => expect(calls()).toEqual([{ call: 'POST /properties/o/restore', body: undefined }]));
  });

  describe('on a phone', () => {
    const original = window.matchMedia;
    beforeEach(() => {
      window.matchMedia = (query: string) =>
        ({ matches: query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList;
    });
    afterEach(() => {
      window.matchMedia = original;
    });

    it('goes in one level at a time and Back goes up', async () => {
      renderPage();

      const top = within(await screen.findByRole('list', { name: 'Places' }));
      expect(screen.queryByRole('tree')).not.toBeInTheDocument();
      fireEvent.click(top.getByRole('link', { name: /Pantry/ }));
      expect(screen.getByRole('heading', { level: 1, name: 'Pantry' })).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole('list', { name: 'Places inside' })).getByRole('link', { name: /Rack/ }));
      expect(address()).toBe('/properties/h/places/rack');
      fireEvent.click(screen.getByRole('button', { name: 'Back to Pantry' }));
      expect(address()).toBe('/properties/h/places/pantry');
      fireEvent.click(screen.getByRole('button', { name: 'Back to Hillside house' }));
      expect(address()).toBe('/properties/h');
    });

    it('goes up from a place opened by its address', async () => {
      renderPage({ path: '/properties/h/places/shelf' });

      fireEvent.click(await screen.findByRole('button', { name: 'Back to Rack' }));
      expect(address()).toBe('/properties/h/places/rack');
    });
  });

  it('offers to add a place from a photo', async () => {
    renderPage({ path: '/properties/h', permissions: [...WRITER, 'capture:use', 'inventory:write'] });
    expect(await screen.findByRole('link', { name: 'Add a place from a photo' })).toHaveAttribute('href', '/capture?purpose=place');
  });

  it("shows a place's description and details, and saves what is edited", async () => {
    const described = housePlaces.map((each) =>
      each.id === 'pantry' ? { ...each, description: 'Dry and dark.', extraDetails: [{ label: 'Lockable', value: 'no' }] } : each,
    );
    const { calls } = renderPage({
      path: '/properties/h/places/pantry',
      answers: { 'GET /properties/h/places': described, 'PATCH /places/pantry': described[0] },
    });
    expect(await screen.findByText('Dry and dark.')).toBeInTheDocument();
    expect(screen.getByText('Lockable:')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Pantry' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), { target: { value: ' ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls()).toEqual([
        { call: 'PATCH /places/pantry', body: { name: 'Pantry', kind: 'room', description: null, extraDetails: [{ label: 'Lockable', value: 'no' }] } },
      ]),
    );
  });
});
