import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { Capture, Proposal } from '../pages/capture/api';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { capture, proposal } from './captureFixtures';
import { picture } from './pictureFixtures';
import { responses } from './propertiesFixtures';

vi.mock('../uploads/uploadObject', () => ({
  uploadObject: async (storage: { initUpload: (input: object) => Promise<{ objectId: string }> }) => ({ id: (await storage.initUpload({})).objectId }),
}));
vi.mock('../uploads/preparePhoto', async (original) => ({
  ...(await original<typeof import('../uploads/preparePhoto')>()),
  preparePhoto: async (file: File) => ({ blob: file, name: file.name, mimeType: 'image/jpeg' }),
}));

const WRITER = ['capture:use', 'inventory:read', 'inventory:write', 'places:read', 'places:write'];

const photos = [1, 2, 3, 4, 5].map((n) => ({ id: `ph${n}`, evidenceId: `e${n}`, position: n, picture: picture(`e${n}`) }));
const of = (...ids: number[]) => ids.map((n) => ({ photoId: `ph${n}`, box: null }));

const drill = proposal('d', 1, 'Halden HD-18 drill', {
  photoId: 'ph1',
  box: null,
  photos: of(1, 2, 3),
  categoryId: 'tools',
  brand: 'Halden',
  model: 'HD-18',
  extraDetails: [{ label: 'In the box', value: 'Charger, case' }],
  sources: [
    { field: 'model', photoId: 'ph3' },
    { field: 'extra:In the box', photoId: 'ph2' },
  ],
});
const hammer = proposal('h', 2, 'Claw hammer', {
  photoId: 'ph4',
  box: null,
  photos: of(4, 5),
  categoryId: 'tools',
  status: 'needs_answer',
  question: {
    kind: 'same_thing',
    text: 'One hammer or two?',
    detail: null,
    options: [
      { id: 'same', label: 'The same one' },
      { id: 'two', label: 'Two hammers' },
    ],
  },
});
const grouped = (proposals: Proposal[] = [drill, hammer]) => capture({ photos, proposals });

function renderPage(first: Capture, answers: Record<string, unknown> = {}) {
  const host = createTestPlatformHost({ permissions: WRITER, responses: { ...responses, 'GET /captures/c1': first, ...answers } });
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

/**
 * A key on a focused control. jsdom does not turn Enter or Space into the click
 * a browser makes on a native button or checkbox, so that is done here, and only
 * for those: anything else would not answer to a keyboard.
 */
function keyboard(element: HTMLElement, key: 'Enter' | ' ') {
  element.focus();
  expect(element).toHaveFocus();
  expect(element.matches(key === ' ' ? 'input[type="checkbox"]' : 'button')).toBe(true);
  fireEvent.keyDown(element, { key });
  fireEvent.keyUp(element, { key });
  fireEvent.click(element);
}

const card = (name: string) => screen.getByRole('listitem', { name });

describe('ReviewPage with several photos', () => {
  it('groups the photos with their items', async () => {
    renderPage(grouped());
    expect(await screen.findByRole('heading', { level: 1, name: '5 photos, 2 things' })).toBeInTheDocument();
    expect(within(card('Halden HD-18 drill')).getAllByRole('button', { name: /Move this photo/ })).toHaveLength(3);
    expect(card('Halden HD-18 drill')).toHaveTextContent('New. Tools. 2 details');
  });

  it('"One hammer or two?" blocks only its own item', async () => {
    const joined = grouped([drill, { ...hammer, status: 'ready', question: null }]);
    const { sent } = renderPage(grouped(), { 'PATCH /proposals/h': joined });
    await screen.findByRole('list', { name: 'What I found' });

    expect(within(card('Claw hammer')).getByText('Needs you')).toBeInTheDocument();
    expect(within(card('Claw hammer')).getByRole('checkbox', { name: 'Add Claw hammer' })).toBeDisabled();
    expect(within(card('Halden HD-18 drill')).getByRole('checkbox')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Add 1 ready' })).toBeEnabled();
    expect(within(card('Claw hammer')).queryByRole('button', { name: 'Something else' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'The same one' }));
    expect(await screen.findByRole('button', { name: 'Add 2 ready' })).toBeEnabled();
    expect(sent('PATCH')[0]!.body).toEqual({ answer: { optionId: 'same' } });
  });

  it('adds only the ticked items', async () => {
    const { sent } = renderPage(grouped([drill, { ...hammer, status: 'ready', question: null }]), {
      'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: grouped() },
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Add Claw hammer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 ready' }));
    await waitFor(() => expect(sent('POST')[0]!.body).toEqual({ proposalIds: ['d'], placeId: 'pantry' }));
  });

  it('move a photo by keyboard', async () => {
    const moved = grouped([{ ...drill, photos: of(1, 2) }, { ...hammer, photos: of(3, 4, 5) }]);
    const { sent } = renderPage(grouped(), { 'PUT /captures/c1/photos/ph3/items': moved });
    await screen.findByRole('list', { name: 'What I found' });

    keyboard(screen.getByRole('button', { name: 'Photo 3 of Halden HD-18 drill. Move this photo' }), 'Enter');
    const dialog = await screen.findByRole('dialog', { name: 'Move this photo' });
    expect(dialog).toHaveTextContent('Now with: Halden HD-18 drill');

    keyboard(within(dialog).getByRole('checkbox', { name: 'Halden HD-18 drill' }), ' ');
    keyboard(within(dialog).getByRole('checkbox', { name: 'Claw hammer' }), ' ');
    keyboard(within(dialog).getByRole('button', { name: 'Done' }), 'Enter');

    await waitFor(() => expect(sent('PUT')[0]!.body).toEqual({ proposalIds: ['h'] }));
    expect(await screen.findByText('Photo moved.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(card('Claw hammer')).getAllByRole('button', { name: /Move this photo/ })).toHaveLength(3);
  });

  it('makes a photo its own item, or removes it', async () => {
    const { sent } = renderPage(grouped(), { 'PUT /captures/c1/photos/ph3/items': grouped() });
    const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Photo 3 of Halden HD-18 drill. Move this photo' }));
    await open();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Halden HD-18 drill' }));
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Something else' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent('PUT')[0]!.body).toEqual({ proposalIds: [], somethingElse: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => expect(sent('PUT')[1]!.body).toEqual({ proposalIds: [] }));
  });

  it('saves what was typed before a photo is moved', async () => {
    const { host } = renderPage(grouped(), { 'PATCH /proposals/d': grouped(), 'PUT /captures/c1/photos/ph3/items': grouped() });
    await screen.findByRole('list', { name: 'What I found' });
    fireEvent.click(within(card('Halden HD-18 drill')).getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Halden HD-18 drill' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'My drill' } });
    fireEvent.click(screen.getByRole('button', { name: 'Photo 3 of Halden HD-18 drill. Move this photo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => expect(host.requests.filter((r) => r.method !== 'GET').map((r) => r.method)).toEqual(['PATCH', 'PUT']));
  });

  it('shows one item with all its photos and says where values were read', async () => {
    const { sent } = renderPage(grouped([drill]), {
      'POST /captures/c1/accept': { accept: { id: 'a1', items: [] }, capture: grouped([drill]) },
    });
    expect(await screen.findByText('3 photos, 1 item. All stay with it.')).toBeInTheDocument();
    expect(screen.getByText('Halden HD-18').parentElement).toHaveTextContent('Photo 3');
    expect(screen.getByText('Charger, case').parentElement).toHaveTextContent('Photo 2');

    fireEvent.click(screen.getByRole('button', { name: 'Photo 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move this photo' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Now with: Halden HD-18 drill');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Add to inventory' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
  });

  it('asks about a stray photo with its two answers only', async () => {
    const stray: Proposal = {
      ...drill,
      status: 'needs_answer',
      question: {
        kind: 'stray_photo',
        photoId: 'ph3',
        text: 'Photo 3 looks like a hammer. Keep it with the drill?',
        detail: null,
        options: [
          { id: 'keep', label: 'Keep it' },
          { id: 'separate', label: 'Make it its own item' },
        ],
      },
    };
    renderPage(grouped([stray]));
    expect(await screen.findByRole('heading', { name: 'Photo 3 looks like a hammer. Keep it with the drill?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Something else' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Photo of the label' })).not.toBeInTheDocument();
  });

  it('asks again while photos are being read, and holds that item back', async () => {
    let reads = 0;
    renderPage(grouped(), {
      'GET /captures/c1': () => {
        reads += 1;
        return grouped([{ ...drill, photoReading: reads > 1 ? null : 'reading' }, hammer]);
      },
    });
    expect(await screen.findByText('Reading the photos again')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 0 ready' })).toBeDisabled();
    expect(await screen.findByRole('button', { name: 'Add 1 ready' }, { timeout: 4000 })).toBeEnabled();
    expect(screen.queryByText('Reading the photos again')).not.toBeInTheDocument();
  });
});

describe('ReviewPage with a photo added to an item', () => {
  const added = { id: 'ph6', evidenceId: 'e6', position: 6, isLabel: true, picture: picture('e6') };
  const withAdded = capture({
    photos: [...photos, added],
    subject: 'one',
    proposals: [{ ...drill, photos: of(1, 2, 3, 4, 5, 6), sources: [{ field: 'model', photoId: 'ph6' }] }],
  });

  it('keeps it among the item’s photos, numbered and movable', async () => {
    renderPage(withAdded);
    expect(await screen.findByText('6 photos, 1 item. All stay with it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Photo 6' })).toBeInTheDocument();
    expect(screen.getByText('Halden HD-18').parentElement).toHaveTextContent('Photo 6');
  });

  it('the "+" tile sends one more photo of the item to be kept and read', async () => {
    const one = capture({ photos: photos.slice(0, 1), subject: 'one', proposals: [{ ...drill, photos: of(1), sources: [] }] });
    let now = one;
    const { sent } = renderPage(one, {
      'GET /captures/c1': () => now,
      'GET /storage/status': { configured: true },
      'POST /storage/objects/upload/init': { objectId: 'o1', uploadId: 'u', partSize: 5_242_880, totalParts: 1, presignedUrls: [{ partNumber: 1, url: 'https://storage.example.test/o1' }], partUploadAuth: 'none' },
      'POST /storage/objects/o1/upload/complete': { id: 'o1', status: 'ready' },
      'GET /storage/objects/o1': { id: 'o1', status: 'ready' },
      'POST /evidence': { id: 'e9', kind: 'photo', mimeType: 'image/jpeg' },
      'POST /proposals/d/label-photo': () => (now = capture({ ...one, proposals: [{ ...one.proposals[0]!, labelReading: 'reading' }] })),
    });
    expect(await screen.findByText('1 photo, 1 item.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a photo of this item' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Choose a photo of this item'), { target: { files: [new File(['invented'], 'back.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText('Reading the photo')).toBeInTheDocument();
    expect(sent('POST').find((each) => each.path === '/proposals/d/label-photo')!.body).toEqual({ evidenceId: 'e9' });
  });

  it('shows a photo no item holds, and lets it be given one', async () => {
    const { sent } = renderPage(grouped([{ ...drill, photos: of(1, 2) }, { ...hammer, photos: of(4, 5) }]), {
      'PUT /captures/c1/photos/ph3/items': grouped(),
    });
    const loose = await screen.findByRole('region', { name: '1 photo with no item' });
    fireEvent.click(within(loose).getByRole('button', { name: 'Photo 3, with no item. Move this photo' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Now with no item');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Halden HD-18 drill' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent('PUT')[0]!.body).toEqual({ proposalIds: ['d'] }));
    await waitFor(() => expect(screen.queryByRole('region', { name: '1 photo with no item' })).not.toBeInTheDocument());
  });

  it('says the photos are still being read when the API refuses to add', async () => {
    let reads = 0;
    renderPage(grouped([drill]), {
      'GET /captures/c1': () => grouped([{ ...drill, photoReading: (reads += 1) > 1 ? 'reading' : null }]),
      'POST /captures/c1/accept': () => {
        throw createTestApiError(409, 'The photos are still being read. Wait a moment, then add it.', 'PHOTOS_BEING_READ');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add to inventory' }));
    expect(await screen.findByText('The photos are still being read. Wait a moment, then add it.')).toBeInTheDocument();
    expect(await screen.findByText('Reading the photos again')).toBeInTheDocument();
  });
});
