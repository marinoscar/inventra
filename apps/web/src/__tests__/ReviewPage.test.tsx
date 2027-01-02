import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { Capture } from '../pages/capture/api';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { batteries, bulb, capture, flour, pantry, proposal } from './captureFixtures';
import { large } from './reviewFixtures';
import { responses } from './propertiesFixtures';

vi.mock('../uploads/uploadObject', () => ({
  uploadObject: async (storage: { initUpload: (input: object) => Promise<{ objectId: string }> }) => ({ id: (await storage.initUpload({})).objectId }),
}));
vi.mock('../uploads/preparePhoto', async (original) => ({
  ...(await original<typeof import('../uploads/preparePhoto')>()),
  preparePhoto: async (file: File) => ({ blob: file, name: file.name, mimeType: 'image/jpeg' }),
}));

const WRITER = ['capture:use', 'inventory:read', 'inventory:write', 'places:read', 'places:write'];

function renderPage(first: Capture | (() => Capture), answers: Record<string, unknown> = {}, permissions = WRITER) {
  const host = createTestPlatformHost({ permissions, responses: { ...responses, 'GET /captures/c1': first, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/capture/c1']}>
        <Routes>
          <Route path="/review" element={<h1>To review</h1>} />
          <Route path="/capture/:id" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const sent = (method: string) => host.requests.filter((request) => request.method === method);
  return { host, sent };
}

const list = () => screen.findByRole('list', { name: 'What I found' });
// The row itself opens and closes; its actions do not.
const row = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'What I found' }))
    .getAllByRole('button', { name })
    .find((each) => each.hasAttribute('aria-expanded'))!;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const accepted = (over: Partial<Capture> = {}) =>
  capture({
    proposals: [
      { ...flour, status: 'accepted', accepted: { acceptId: 'a1', productId: 'flour', assetIds: [] }, decidedBy: { id: 'test-user', name: 'Sam' } },
      { ...batteries, status: 'accepted', accepted: { acceptId: 'a1', productId: 'aa', assetIds: [] }, decidedBy: { id: 'test-user', name: 'Sam' } },
      bulb,
    ],
    accepts: [{ id: 'a1', action: null, quantity: null, proposalIds: ['p1', 'p3'], placeId: null, createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }],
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

  it('keeps what was typed on a row while another is edited, and saves both before adding', async () => {
    const { host, sent } = renderPage(capture(), {
      'PATCH /proposals/p1': capture(),
      'PATCH /proposals/p3': capture(),
      'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: accepted() },
    });
    await list();
    fireEvent.click(row(/AA batteries/));
    press('Edit AA batteries');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'How many' }), { target: { value: '4' } });
    fireEvent.click(row(/Almond flour/));
    expect(row(/AA batteries/)).toHaveTextContent('Changes not saved yet');
    press('Edit Almond flour');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Oat flour' } });
    press('Add 2 ready items');

    await screen.findByText('Added 2 items');
    expect(sent('PATCH').map((each) => each.body)).toEqual([{ name: 'Oat flour' }, { quantity: 4 }]);
    expect(host.requests.filter((r) => r.method !== 'GET').map((r) => r.method)).toEqual(['PATCH', 'PATCH', 'POST']);
  });

  it('shows the draft again when the row is edited again, and drops it only on Cancel', async () => {
    renderPage(capture());
    await list();
    fireEvent.click(row(/AA batteries/));
    press('Edit AA batteries');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'How many' }), { target: { value: '4' } });
    // Closing the row and coming back keeps it.
    fireEvent.click(row(/AA batteries/));
    fireEvent.click(row(/AA batteries/));
    expect(screen.getByRole('spinbutton', { name: 'How many' })).toHaveValue(4);
    press('Cancel');
    press('Edit AA batteries');
    expect(screen.getByRole('spinbutton', { name: 'How many' })).toHaveValue(2);
  });

  it('sends a place that was just chosen before adding, never beside it', async () => {
    const moved = capture({ placeId: 'gshelf', place: { ...pantry, id: 'gshelf', path: ['Garage', 'Shelf 1'] } });
    const order: string[] = [];
    const { sent } = renderPage(capture(), {
      'PATCH /captures/c1': () => {
        order.push('place');
        return moved;
      },
      'POST /captures/c1/accept': () => {
        order.push('add');
        return { accept: { id: 'a1', items: [] }, capture: accepted() };
      },
    });
    await list();
    const where = screen.getByRole('textbox', { name: 'Put them in' });
    await waitFor(() => expect(where).toHaveValue('Hillside house, Pantry'));
    fireEvent.change(where, { target: { value: 'shelf 1' } });
    press('Hillside house, Garage, Shelf 1');
    // Well before the debounce.
    press('Add 2 ready items');

    await screen.findByText('Added 2 items');
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(order).toEqual(['place', 'add']);
    expect(sent('PATCH')).toHaveLength(1);
    expect(sent('POST')[0]!.body).toEqual({ proposalIds: ['p1', 'p3'], placeId: 'gshelf' });
  });

  const sauce = proposal('p2', 2, 'Tomato sauce', {
    productId: 'sauce',
    product: { id: 'sauce', name: 'Tomato sauce', held: 4, archived: false },
    match: { outcome: 'likely', rule: 'name', reason: 'The same name', candidates: [{ productId: 'sauce', name: 'Tomato sauce', reason: 'The same name' }] },
  });

  it('marks one likely match "Check", with "It is different" on the row', async () => {
    const { sent } = renderPage(capture({ proposals: [flour, sauce] }), { 'PATCH /proposals/p2': capture() });
    await list();
    expect(row(/Tomato sauce/)).toHaveTextContent('Check: matches Tomato sauce. The same name');
    expect(row(/Tomato sauce/)).not.toHaveTextContent('Known item');
    // Not chosen: the row was never tapped.
    press('It is different: Tomato sauce');
    await waitFor(() => expect(sent('PATCH')[0]!.body).toEqual({ productId: null }));
  });

  it('says a matched item is archived, does not count it, and offers it as new', async () => {
    const archived = { ...sauce, product: { ...sauce.product!, archived: true } };
    renderPage(capture({ proposals: [flour, archived] }));
    await list();
    expect(row(/Tomato sauce/)).toHaveTextContent('is archived');
    expect(screen.getByRole('button', { name: 'Add 1 ready item' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'It is different: Tomato sauce' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Tomato sauce' })).toHaveAttribute('href', '/inventory/products/sauce');
  });

  it('marks the row a refusal names', async () => {
    renderPage(capture(), {
      'POST /captures/c1/accept': () => {
        throw createTestApiError(400, 'Things tracked one by one need a whole number from 1 to 40.', 'CAPTURE_ASSET_QUANTITY', { proposalId: 'p3' });
      },
    });
    await list();
    press('Add 2 ready items');
    await waitFor(() => expect(row(/AA batteries/)).toHaveTextContent('Not added: Things tracked one by one'));
    expect(row(/Almond flour/)).not.toHaveTextContent('Not added');
  });

  it('marks the archived one when the refusal does not name it', async () => {
    let now = capture({ proposals: [flour, sauce] });
    renderPage(now, {
      'GET /captures/c1': () => now,
      'POST /captures/c1/accept': () => {
        now = capture({ proposals: [flour, { ...sauce, product: { ...sauce.product!, archived: true } }] });
        throw createTestApiError(409, 'This product is archived. Restore it first.', 'PRODUCT_ARCHIVED');
      },
    });
    await list();
    press('Add 2 ready items');
    await waitFor(() => expect(row(/Tomato sauce/)).toHaveTextContent('Not added: This product is archived'));
  });

  const choosePhoto = () => fireEvent.change(screen.getByLabelText('Choose a photo of the label'), { target: { files: [new File(['invented'], 'label.jpg', { type: 'image/jpeg' })] } });
  const reading = (labelReading: 'reading' | 'failed') => capture({ proposals: [flour, batteries, { ...bulb, labelReading }] });

  it('offers a photo of the label after "Something else", sends it and asks until it is read', async () => {
    let now = capture();
    const { sent } = renderPage(now, {
      'GET /captures/c1': () => now,
      'GET /storage/status': { configured: true },
      'POST /storage/objects/upload/init': { objectId: 'o1', uploadId: 'u', partSize: 5_242_880, totalParts: 1, presignedUrls: [{ partNumber: 1, url: 'https://storage.example.test/o1' }], partUploadAuth: 'none' },
      'POST /storage/objects/o1/upload/complete': { id: 'o1', status: 'ready' },
      'GET /storage/objects/o1': { id: 'o1', status: 'ready' },
      'POST /evidence': { id: 'e9', kind: 'photo', mimeType: 'image/jpeg' },
      'POST /proposals/p5/label-photo': () => (now = reading('reading')),
    });
    await list();
    const names = within(screen.getByRole('region', { name: 'Which bulbs are these?' })).getAllByRole('button').map((each) => each.textContent);
    expect(names).toEqual(['Same as my E26 bulbs', 'Something else', 'Photo of the label']);
    choosePhoto();

    expect(await screen.findByText('Reading the photo', { selector: 'p' })).toBeInTheDocument();
    expect(sent('POST').find((each) => each.path === '/proposals/p5/label-photo')!.body).toEqual({ evidenceId: 'e9' });
    now = capture({ proposals: [flour, batteries, { ...bulb, status: 'ready', question: null }] });
    expect(await screen.findByRole('button', { name: 'Add 3 ready items' }, { timeout: 4000 })).toBeInTheDocument();
  });

  it('says the label could not be read, and lets another photo be chosen', async () => {
    renderPage(reading('failed'));
    await list();
    expect(screen.getByText(/The photo could not be read/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Photo of the label' })).toBeEnabled();
  });

  it('says when the photo of the label was not sent', async () => {
    renderPage(capture(), {
      'POST /storage/objects/upload/init': () => {
        throw createTestApiError(503, 'Storage is not available');
      },
    });
    await list();
    choosePhoto();
    expect(await screen.findByText(/The photo was not sent\. Storage is not available/)).toBeInTheDocument();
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

  it('one thing: a value the label spells without the space was read from it', async () => {
    const lamp = proposal('p1', 1, 'Invented bulb', { categoryId: 'lighting', attributes: { power: 9 }, labelText: '9W' });
    renderPage(capture({ proposals: [lamp] }));
    expect(await screen.findByText('9 W')).toBeInTheDocument();
    expect(screen.getByText('Label read')).toBeInTheDocument();
    expect(screen.queryByText('Suggested')).not.toBeInTheDocument();
  });

  it('names what was added after the item it went into', async () => {
    const known = { ...flour, status: 'accepted' as const, productId: 'flour', product: { id: 'flour', name: 'Invented pantry flour', held: 1, archived: false }, accepted: { acceptId: 'a1', productId: 'flour', assetIds: [] }, decidedBy: { id: 'test-user', name: 'Sam' } };
    renderPage(capture({ proposals: [known], accepts: [{ id: 'a1', action: null, quantity: null, proposalIds: ['p1'], placeId: null, createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }] }));
    expect(await screen.findByText('Added Invented pantry flour')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invented pantry flour' })).toHaveAttribute('href', '/inventory/products/flour');
    expect(screen.queryByText(/Almond flour/)).not.toBeInTheDocument();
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
    expect(await screen.findByText('Looking at your photos')).toBeInTheDocument();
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
    expect(await screen.findByText('Looking at your photos')).toBeInTheDocument();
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

// ---------------------------------------------------------------- Many at once

const many = () => screen.findByRole('list', { name: 'What I found' });
const tick = (name: string) => screen.getByRole('checkbox', { name: `Add ${name}` });
const adding = (over: Partial<Capture> = {}) => ({ accept: { id: 'a1', items: [] }, capture: large(over) });

describe('ReviewPage with many things', () => {
  it('starts with the ready ones selected and never a question, and the button says how many', async () => {
    const { sent } = renderPage(large(), { 'POST /captures/c1/accept': adding() });
    await many();
    expect(screen.getByRole('heading', { level: 1, name: '9 things from 12 photos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All 9' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Ready 7' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Questions 2' })).toBeInTheDocument();
    expect(tick('Drill bit set')).toBeChecked();
    expect(tick('paint')).not.toBeChecked();
    expect(tick('paint')).toBeDisabled();

    fireEvent.click(tick('Work gloves'));
    press('Add 6 selected');
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('POST')[0]!.body).toEqual({ proposalIds: ['r1', 'r2', 'r4', 'r5', 'r6', 'r7'], placeId: null });
  });

  it('"Select all" skips questions, and the header box unticks and ticks all the ready ones', async () => {
    renderPage(large());
    await many();
    const header = () => screen.getByRole('checkbox', { name: 'Select all 7 that are ready' });
    fireEvent.click(header());
    expect(screen.getByRole('button', { name: 'Add 0 selected' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Set a place' })).toBeDisabled();
    fireEvent.click(header());
    expect(screen.getByRole('button', { name: 'Add 7 selected' })).toBeEnabled();
    expect(tick('screws')).not.toBeChecked();
  });

  it('filters to the questions and back', async () => {
    renderPage(large());
    await many();
    press('Questions 2');
    const rows = within(screen.getByRole('list', { name: 'What I found' })).getAllByRole('listitem');
    expect(rows.map((each) => each.getAttribute('aria-label'))).toEqual(['paint', 'screws']);
    expect(screen.getByRole('button', { name: 'Add 7 selected' })).toBeInTheDocument();
  });

  it('sets a category and says "Do not add" for all that are selected at once', async () => {
    const { sent } = renderPage(large(), { 'POST /captures/c1/bulk': large() });
    await many();
    press('Category');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(screen.getByRole('option', { name: 'Tools' }));
    press('Set category');
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('POST')[0]!.body).toEqual({ proposalIds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'], change: { categoryId: 'tools' } });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Do not add' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Do not add 7 things?' })).getByRole('button', { name: 'Do not add' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(2));
    expect(sent('POST')[1]!.body).toMatchObject({ change: { reject: true } });
  });

  it('adds nothing when one cannot be added, and names it', async () => {
    renderPage(large(), {
      'POST /captures/c1/accept': () => {
        throw createTestApiError(409, 'Stud finder cannot be added.', 'PROPOSAL_STATE', { proposalId: 'r5' });
      },
    });
    await many();
    press('Add 7 selected');
    expect(await screen.findByText('Not added: Stud finder cannot be added.')).toBeInTheDocument();
  });

  it('comes back part-way: what was added is done, and only the rest is offered, with Undo', async () => {
    const half = large();
    half.proposals = half.proposals.map((each) =>
      ['r1', 'r2', 'r3'].includes(each.id) ? { ...each, status: 'accepted', accepted: { acceptId: 'a1', productId: each.id, assetIds: [] }, decidedBy: { id: 'test-user', name: 'Sam' } } : each,
    );
    half.accepts = [{ id: 'a1', action: null, quantity: null, proposalIds: ['r1', 'r2', 'r3'], placeId: 'pantry', createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }];
    const { sent } = renderPage(half, { 'POST /captures/c1/accepts/a1/undo': large() });
    await many();
    expect(screen.getByText('Added 3 items')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '6 things from 12 photos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 4 selected' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Add Drill bit set' })).not.toBeInTheDocument();
    press('Undo');
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(await screen.findByRole('checkbox', { name: 'Add Drill bit set' })).toBeChecked();
  });

  it('goes one by one: questions first, then the rest, with Skip', async () => {
    const answered = large();
    answered.proposals = answered.proposals.map((each) => (each.id === 'q2' ? { ...each, status: 'ready', question: null } : each));
    const { sent } = renderPage(large(), { 'PATCH /proposals/q2': answered });
    await many();
    press('One by one');
    expect(await screen.findByRole('heading', { level: 1, name: 'Question 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'paint' })).toBeInTheDocument();
    press('Skip');
    expect(screen.getByRole('heading', { level: 1, name: 'Question 2 of 2' })).toBeInTheDocument();
    press('This one');
    expect(await screen.findByRole('heading', { level: 1, name: 'Item 1 of 7' })).toBeInTheDocument();
    expect(sent('PATCH')[0]!.body).toEqual({ answer: { optionId: 'a' } });
    expect(screen.getByRole('button', { name: 'Add this one' })).toBeInTheDocument();
    press('Back to the list');
    expect(await screen.findByRole('button', { name: 'Add 8 selected' })).toBeInTheDocument();
  });

  it('a capture of more than one group gets the list even with few things', async () => {
    const two = large();
    two.proposals = two.proposals.slice(0, 2);
    renderPage(two);
    await many();
    expect(screen.getByRole('button', { name: 'Ready 2' })).toBeInTheDocument();
  });

  it('says which photos could not be read, and tries them again or sets them aside', async () => {
    const part = large();
    part.groups[2] = { ...part.groups[2]!, status: 'failed', failureCode: 'AI_LIMIT_REACHED' };
    part.notShown = 4;
    const { sent } = renderPage(part, { 'POST /captures/c1/retry': large(), 'POST /captures/c1/dismiss-failed': large() });
    await many();
    expect(screen.getByText(/2 photos could not be read. The AI limit has been reached/)).toBeInTheDocument();
    expect(screen.getByText(/4 more things were seen than one capture can hold/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /with no item/ })).not.toHaveTextContent('5 photos');
    press('Try the rest again');
    await waitFor(() => expect(sent('POST').map((r) => r.path)).toEqual(['/captures/c1/retry']));
  });

  it('stays on the list while the photos that failed are tried again', async () => {
    const part = large();
    part.groups[2] = { ...part.groups[2]!, status: 'failed', failureCode: 'UNREADABLE_RESULT' };
    const again = large({ status: 'processing' });
    again.groups[2] = { ...again.groups[2]!, status: 'waiting' };
    renderPage(part, { 'POST /captures/c1/retry': again });
    await many();
    press('Try again');
    expect(await screen.findByText(/Still looking/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave it running' })).not.toBeInTheDocument();
  });

  it('shows how far it is while it works, and lets what was found be reviewed', async () => {
    const running = large({ status: 'processing', progress: { donePhotos: 5, totalPhotos: 12, found: 9 } });
    running.groups[1] = { ...running.groups[1]!, status: 'working' };
    renderPage(running);
    expect(await screen.findByRole('heading', { level: 1, name: '12 photos' })).toBeInTheDocument();
    expect(screen.getByText('5 of 12 done. 9 things found so far.')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Photos looked at' })).toHaveAttribute('aria-valuetext', '5 of 12');
    expect(screen.getByRole('heading', { name: 'You can leave now' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Found so far' })).toBeInTheDocument();
    expect(screen.getByText('+9')).toBeInTheDocument();

    press('Review 9 now');
    expect(await screen.findByRole('button', { name: 'Add 7 selected' })).toBeEnabled();
    expect(screen.getByText(/Still looking: 5 of 12 photos done/)).toBeInTheDocument();
  });

  it('"Leave it running" goes to To review', async () => {
    renderPage(large({ status: 'processing' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave it running' }));
    expect(await screen.findByRole('heading', { name: 'To review' })).toBeInTheDocument();
  });

  /** The capture as first loaded, then as the polls have it: one more thing found. */
  function arriving() {
    const first = large({ status: 'processing' });
    first.groups[2] = { ...first.groups[2]!, status: 'working' };
    const later = large({ status: 'processing' });
    later.groups[2] = { ...later.groups[2]!, status: 'working' };
    later.proposals = [...later.proposals, proposal('n1', 10, 'Late kettle')];
    return { first, later };
  }
  const reviewNow = async () => fireEvent.click(await screen.findByRole('button', { name: /Review \d+ now/ }));

  it('does not tick what is found after the list was shown, and offers it', async () => {
    const { first, later } = arriving();
    let calls = 0;
    renderPage(() => ((calls += 1) === 1 ? first : later));
    await reviewNow();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all 7 that are ready' }));
    expect(await screen.findByRole('checkbox', { name: 'Add Late kettle' }, { timeout: 4000 })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Add 0 selected' })).toBeInTheDocument();
    press('1 new, select them');
    expect(tick('Late kettle')).toBeChecked();
    expect(tick('Drill bit set')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Add 1 selected' })).toBeInTheDocument();
  });

  it('reads again and drops a selected thing that was joined with another', async () => {
    const joined = large();
    joined.proposals = joined.proposals.filter((each) => each.id !== 'r7');
    let calls = 0;
    const { sent } = renderPage(() => ((calls += 1) === 1 ? large() : joined), {
      'POST /captures/c1/accept': () => {
        throw createTestApiError(404, 'Proposal not found');
      },
    });
    await many();
    press('Add 7 selected');
    expect(await screen.findByText(/was joined with another thing or removed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 6 selected' })).toBeEnabled();
    expect(sent('POST')).toHaveLength(1);
  });

  it('one by one stays on a thing while it still asks', async () => {
    const again = large();
    again.proposals = again.proposals.map((each) =>
      each.id === 'q1' ? { ...each, question: { kind: 'choice' as const, text: 'How many are there?', detail: null, options: [{ id: 'b', label: 'Two of them' }] } } : each,
    );
    renderPage(large(), { 'PATCH /proposals/q1': again });
    await many();
    press('One by one');
    fireEvent.click(await screen.findByRole('button', { name: 'This one' }));
    expect(await screen.findByRole('button', { name: 'Two of them' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Question 1 of 2' })).toBeInTheDocument();
  });

  it('keeps what was added, with its Undo, when all found so far is added and the rest still runs', async () => {
    const { first } = arriving();
    first.proposals = first.proposals.map((each) => ({ ...each, status: 'accepted' as const, question: null, accepted: { acceptId: 'a1', productId: each.id, assetIds: [] } }));
    first.accepts = [{ id: 'a1', action: null, quantity: null, proposalIds: first.proposals.map((each) => each.id), placeId: null, createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }];
    renderPage(first);
    expect(await screen.findByText('Added 9 items')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'You can leave now' })).toBeInTheDocument();
  });

  it('ticks the second of two that the person made, when nothing is still read', async () => {
    const asked = large();
    asked.proposals[0] = { ...asked.proposals[0]!, status: 'needs_answer', question: { kind: 'same_thing', text: 'One set or two?', detail: null, options: [{ id: 'two', label: 'Two sets' }] } };
    const split = large();
    split.proposals = [...split.proposals, proposal('n1', 10, 'Second set')];
    renderPage(asked, { 'PATCH /proposals/r1': split });
    await many();
    fireEvent.click(row(/Drill bit set/));
    fireEvent.click(await screen.findByRole('button', { name: 'Two sets' }));
    expect(await screen.findByRole('checkbox', { name: 'Add Second set' })).toBeChecked();
    expect(screen.queryByRole('button', { name: /new, select them/ })).not.toBeInTheDocument();
  });
});
