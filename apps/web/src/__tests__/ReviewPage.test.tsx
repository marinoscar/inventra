import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { Capture } from '../pages/capture/api';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { batteries, bulb, capture, flour, pantry, proposal } from './captureFixtures';
import { responses } from './propertiesFixtures';

const WRITER = ['capture:use', 'inventory:read', 'inventory:write', 'places:read', 'places:write'];

function renderPage(first: Capture, answers: Record<string, unknown> = {}, permissions = WRITER) {
  const host = createTestPlatformHost({ permissions, responses: { ...responses, 'GET /captures/c1': first, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/capture/c1']}>
        <Routes>
          <Route path="/capture/:id" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const sent = (method: string) => host.requests.filter((request) => request.method === method);
  return { host, sent };
}

const list = () => screen.findByRole('list', { name: 'What I found' });
const row = (name: RegExp) => within(screen.getByRole('list', { name: 'What I found' })).getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const accepted = (over: Partial<Capture> = {}) =>
  capture({
    proposals: [
      { ...flour, status: 'accepted', accepted: { acceptId: 'a1', productId: 'flour', assetIds: [] }, decidedBy: { id: 'test-user', name: 'Sam' } },
      { ...batteries, status: 'accepted', accepted: { acceptId: 'a1', productId: 'aa', assetIds: [] }, decidedBy: { id: 'test-user', name: 'Sam' } },
      bulb,
    ],
    accepts: [{ id: 'a1', proposalIds: ['p1', 'p3'], placeId: null, createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }],
    ...over,
  });

beforeEach(() => localStorage.clear());

describe('ReviewPage', () => {
  it('counts on the button exactly what will be added, never what waits for an answer', async () => {
    const { sent } = renderPage(capture(), { 'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: accepted() } });

    expect(await screen.findByRole('heading', { level: 1, name: '3 things found in this photo' })).toBeInTheDocument();
    press('Add 2 ready items');

    expect(await screen.findByText('Added 2 items')).toBeInTheDocument();
    const [post] = sent('POST');
    expect(post!.body).toEqual({ proposalIds: ['p1', 'p3'], placeId: 'pantry' });
    expect(post!.headers?.['Idempotency-Key']).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Pantry' })).toHaveAttribute('href', '/properties/h/places/pantry');
    // Nothing is left that could be added without an answer.
    expect(screen.queryByRole('button', { name: /^Save in|^Add \d/ })).toBeDisabled();
  });

  it('a question blocks only its own row, and answering it lets the row in', async () => {
    const answered = capture({ proposals: [flour, batteries, { ...bulb, status: 'ready', question: null }] });
    const { sent } = renderPage(capture(), { 'PATCH /proposals/p5': answered });
    await list();

    expect(row(/Light bulb/)).toHaveTextContent('Needs you');
    expect(row(/Almond flour/)).not.toHaveTextContent('Needs you');
    expect(screen.getByRole('button', { name: 'Add 2 ready items' })).toBeEnabled();

    press('Same as my E26 bulbs');
    expect(await screen.findByRole('button', { name: 'Add 3 ready items' })).toBeEnabled();
    expect(sent('PATCH')[0]!.body).toEqual({ answer: { optionId: 'e26' } });
  });

  it('takes "Something else" as the answer, with what the person says', async () => {
    const { sent } = renderPage(capture(), { 'PATCH /proposals/p5': capture() });
    await list();
    press('Something else');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Candle bulb' } });
    press('Save answer');
    await waitFor(() => expect(sent('PATCH')[0]!.body).toEqual({ name: 'Candle bulb', answer: { other: true } }));
  });

  it('saves what was edited and then adds it', async () => {
    const edited = capture({ proposals: [flour, { ...batteries, quantity: 4, editedFields: ['quantity'] }, bulb] });
    const { host, sent } = renderPage(capture(), {
      'PATCH /proposals/p3': edited,
      'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: accepted() },
    });
    await list();
    fireEvent.click(row(/AA batteries/));
    press('Edit AA batteries');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'How many' }), { target: { value: '4' } });
    // Not saved by hand: adding saves it first.
    press('Add 2 ready items');

    await screen.findByText('Added 2 items');
    expect(sent('PATCH')[0]!.body).toEqual({ quantity: 4 });
    expect(host.requests.filter((r) => r.method !== 'GET').map((r) => r.method)).toEqual(['PATCH', 'POST']);
  });

  it('shows what the server refused and keeps the list', async () => {
    renderPage(capture(), {
      'POST /captures/c1/accept': () => {
        throw createTestApiError(409, 'That place is archived. Restore it first.', 'PLACE_ARCHIVED');
      },
    });
    await list();
    press('Add 2 ready items');
    expect(await screen.findByRole('alert')).toHaveTextContent('That place is archived');
    expect(screen.getByRole('button', { name: 'Add 2 ready items' })).toBeEnabled();
  });

  it('says so when someone else already decided, and shows how it is now', async () => {
    let now = capture();
    renderPage(capture(), {
      'GET /captures/c1': () => now,
      'POST /captures/c1/accept': () => {
        now = accepted({ proposals: accepted().proposals.map((p) => (p.decidedBy ? { ...p, decidedBy: { id: 'other', name: 'Alex' } } : p)) });
        throw createTestApiError(409, 'This was already decided, or still needs an answer.', 'PROPOSAL_STATE');
      },
    });
    await list();
    press('Add 2 ready items');
    expect(await screen.findByText(/Someone else already decided this one/)).toBeInTheDocument();
    expect(screen.getByText('Alex added 2 items')).toBeInTheDocument();
  });

  it('undoes the whole lot', async () => {
    const { sent } = renderPage(accepted(), { 'POST /captures/c1/accepts/a1/undo': capture() });
    await screen.findByText('Added 2 items');
    press('Undo');
    expect(await screen.findByRole('button', { name: 'Add 2 ready items' })).toBeInTheDocument();
    expect(sent('POST')).toHaveLength(1);
  });

  it('one thing is a filled-in form, saved with one tap', async () => {
    const drill = proposal('p1', 1, 'Halden HD-18 cordless drill', { brand: 'Halden', model: 'HD-18', labelText: 'HALDEN HD-18', usedFor: 'Holes, screws' });
    const { sent } = renderPage(capture({ proposals: [drill] }), {
      'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: capture({ proposals: [drill] }) },
    });
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Halden HD-18 cordless drill');
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Where does it go?' })).toHaveValue('Hillside house, Pantry'));
    expect(screen.getByText('Label read')).toBeInTheDocument();
    expect(screen.getByText('Suggested')).toBeInTheDocument();
    press('Save in Pantry');
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
  });

  it('one thing: changing a value on the form does not open every field, and is saved before adding', async () => {
    const drill = proposal('p1', 1, 'Invented drill', { usedFor: 'Holes' });
    const { sent } = renderPage(capture({ proposals: [drill] }), {
      'PATCH /proposals/p1': capture({ proposals: [drill] }),
      'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: capture({ proposals: [drill] }) },
    });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Invented hammer drill' } });
    expect(screen.queryByRole('textbox', { name: 'Description' })).not.toBeInTheDocument();
    press('Save in Pantry');
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('PATCH')[0]!.body).toEqual({ name: 'Invented hammer drill' });
  });

  it('finds the place in words, offers a choice, and creates one that is missing', async () => {
    const { sent } = renderPage(capture(), {
      'PATCH /captures/c1': capture({ placeId: 'gshelf', place: { ...pantry, id: 'gshelf', path: ['Garage', 'Shelf 1'] } }),
      'POST /places': { id: 'new', propertyId: 'h' },
    });
    await list();
    const where = () => screen.getByRole('textbox', { name: 'Put them in' });
    await waitFor(() => expect(where()).toHaveValue('Hillside house, Pantry'));

    fireEvent.change(where(), { target: { value: 'shelf 1' } });
    expect(screen.getByRole('button', { name: 'Add 2 ready items' })).toBeDisabled();
    press('Hillside house, Garage, Shelf 1');
    await waitFor(() => expect(sent('PATCH')[0]!.body).toEqual({ placeId: 'gshelf' }));

    fireEvent.change(where(), { target: { value: 'attic' } });
    press('Create Attic in Hillside house?');
    await waitFor(() => expect(sent('POST')[0]!.body).toEqual({ propertyId: 'h', parentId: null, name: 'Attic', kind: 'other' }));
  });

  it('says it is working, then shows what was found', async () => {
    let now = capture({ status: 'processing', proposals: [] });
    renderPage(now, { 'GET /captures/c1': () => now });
    expect(await screen.findByText('Looking at 1 photo')).toBeInTheDocument();
    now = capture();
    expect(await screen.findByRole('list', { name: 'What I found' }, { timeout: 4000 })).toBeInTheDocument();
  });

  it('says why it failed and tries again', async () => {
    const { sent } = renderPage(capture({ status: 'failed', failureCode: 'AI_DISABLED', proposals: [] }), {
      'POST /captures/c1/retry': capture({ status: 'processing', proposals: [] }),
    });
    expect(await screen.findByText(/AI is off/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add by hand' })).toHaveAttribute('href', '/inventory/new');
    press('Retry');
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await screen.findByText('Looking at 1 photo')).toBeInTheDocument();
  });

  it('has words for nothing found, a code it does not know, and a capture that is not here', async () => {
    renderPage(capture({ proposals: [] }));
    expect(await screen.findByRole('heading', { name: 'Nothing found in this photo' })).toBeInTheDocument();
  });

  it('shows a plain message for an unknown failure', async () => {
    renderPage(capture({ status: 'failed', failureCode: 'SOMETHING_NEW', proposals: [] }));
    expect(await screen.findByText(/Something went wrong while looking/)).toBeInTheDocument();
  });

  it('answers 404 in words', async () => {
    renderPage(capture(), {
      'GET /captures/c1': () => {
        throw createTestApiError(404, 'Capture not found');
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('This capture is not here.');
  });
});
