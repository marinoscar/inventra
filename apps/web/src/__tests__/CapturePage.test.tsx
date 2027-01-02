import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { CapturePage } from '../pages/capture/CapturePage';
import { handOver } from '../pages/capture/handoff';
import { capture } from './captureFixtures';
import { toReview } from './reviewFixtures';
import { responses } from './propertiesFixtures';
import { invented, uploadHost } from './uploadFixtures';

vi.mock('../uploads/uploadObject', () => ({ uploadObject: async () => ({ id: 'o1' }) }));
vi.mock('../uploads/preparePhoto', async (original) => ({
  ...(await original<typeof import('../uploads/preparePhoto')>()),
  preparePhoto: async (file: File) => ({ blob: file, name: file.name, mimeType: 'image/jpeg' }),
}));

const PERMISSIONS = ['capture:use', 'inventory:write', 'places:read', 'places:write'];

function Address() {
  return <div data-testid="address">{useLocation().pathname}</div>;
}

function renderPage({ ai = true, answers = {} as Record<string, unknown>, path = '/capture' } = {}) {
  const host = uploadHost(
    { ...responses, 'GET /captures/to-review?page=1&pageSize=1': toReview(), 'POST /captures': capture({ id: 'new' }), ...answers },
    PERMISSIONS,
  );
  vi.spyOn(host.viewer, 'isFeatureEnabled').mockImplementation((feature) => ai && feature === 'ai');
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <CapturePage />
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const posted = (path: string) => host.requests.filter((r) => r.method === 'POST' && r.path === path).map((r) => r.body);
  return { host, posted };
}

const choose = (...names: string[]) => fireEvent.change(screen.getByTestId('file-input'), { target: { files: names.map((name) => invented(name)) } });
const find = () => screen.getByRole('button', { name: 'Find details' });

beforeEach(() => localStorage.clear());

describe('CapturePage', () => {
  it('sends the saved photos and the place said in words, then opens the capture', async () => {
    const { posted } = renderPage();
    await screen.findByRole('button', { name: 'Choose photos' });
    choose('shelf.jpg');
    fireEvent.change(screen.getByRole('textbox', { name: 'Where do they go? (optional)' }), { target: { value: 'garage' } });
    await screen.findByText('Hillside house, Garage');
    await waitFor(() => expect(find()).toBeEnabled());
    fireEvent.click(find());

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/capture/new'));
    expect(posted('/captures')).toEqual([{ evidenceIds: ['e1'], placeId: 'garage', subject: 'several' }]);
    expect(localStorage.getItem('inventra.capture.lastPlace')).toBe('garage');
  });

  it('asks what is in the photos, and sends "one thing"', async () => {
    const { posted } = renderPage();
    await screen.findByRole('button', { name: 'Choose photos' });
    expect(screen.getByRole('radio', { name: 'Several things' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'One thing' }));
    choose('front.jpg');
    expect(await screen.findByRole('heading', { name: '1 photo' })).toBeInTheDocument();
    expect(screen.getByText('Up to 40')).toBeInTheDocument();
    expect(screen.getByText('Inventra reads the first 10 photos. The others are kept with the item.')).toBeInTheDocument();
    await waitFor(() => expect(find()).toBeEnabled());
    fireEvent.click(find());
    await waitFor(() => expect(posted('/captures')).toEqual([{ evidenceIds: ['e1'], subject: 'one' }]));
  });

  it('starts with the last place used', async () => {
    localStorage.setItem('inventra.capture.lastPlace', 'pantry');
    renderPage();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Where do they go? (optional)' })).toHaveValue('Hillside house, Pantry'));
  });

  it('takes at most forty photos', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Choose photos' });
    choose(...Array.from({ length: 42 }, (_, i) => `photo-${i}.jpg`));
    expect(await screen.findByText('Up to 40 photos at a time.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(40);
  });

  it('asks to keep the app open while photos upload', async () => {
    let record!: (value: object) => void;
    renderPage({ answers: { 'POST /evidence': () => new Promise((resolve) => (record = resolve)) } });
    await screen.findByRole('button', { name: 'Choose photos' });
    choose('shelf.jpg');
    expect(await screen.findByText(/Keep Inventra open while photos upload/)).toBeInTheDocument();
    await waitFor(() => expect(record).toBeDefined());
    record({ id: 'e1', kind: 'photo', mimeType: 'image/jpeg', duplicate: false });
    await waitFor(() => expect(find()).toBeEnabled());
    expect(screen.queryByText(/Keep Inventra open/)).not.toBeInTheDocument();
  });

  it('takes the photos handed over by the camera button', async () => {
    handOver([invented('from-camera.jpg')]);
    renderPage();
    expect(await screen.findByRole('listitem', { name: 'from-camera.jpg' })).toBeInTheDocument();
  });

  it('leads to To review, with how many batches are ready', async () => {
    renderPage({ answers: { 'GET /captures/to-review?page=1&pageSize=1': toReview([], { total: 3, readyCount: 2 }) } });
    expect(await screen.findByRole('link', { name: /To review.*2 ready/ })).toHaveAttribute('href', '/review');
  });

  it('says nothing of To review when nothing waits', async () => {
    const { host } = renderPage();
    await waitFor(() => expect(host.requests.some((r) => r.path.startsWith('/captures/to-review'))).toBe(true));
    expect(screen.queryByRole('link', { name: /To review/ })).not.toBeInTheDocument();
  });

  it('offers adding by hand while AI is off', async () => {
    renderPage({ ai: false });
    expect(screen.getByRole('link', { name: 'Add by hand' })).toHaveAttribute('href', '/inventory/new');
    expect(screen.queryByRole('button', { name: 'Find details' })).not.toBeInTheDocument();
  });

  it('sends photos of a place with its purpose, and not the place last used', async () => {
    localStorage.setItem('inventra.capture.lastPlace', 'pantry');
    const { posted } = renderPage();
    await screen.findByRole('button', { name: 'Choose photos' });
    fireEvent.click(screen.getByRole('radio', { name: 'A place' }));
    expect(screen.getByRole('textbox', { name: 'What is it in? (optional)' })).toHaveValue('');
    choose('room.jpg');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read this place' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Read this place' }));
    await waitFor(() => expect(posted('/captures')).toEqual([{ evidenceIds: ['e1'], purpose: 'place' }]));
  });

  it('still takes the photo of a place with AI off', async () => {
    renderPage({ ai: false, path: '/capture?purpose=place&place=garage' });
    expect(await screen.findByRole('button', { name: 'Choose photos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'What is it in? (optional)' })).toHaveValue('Hillside house, Garage'));
  });

  it('from a place, says everything goes there, over the place last used, and can be changed', async () => {
    localStorage.setItem(`inventra.capture.lastPlace`, 'pantry');
    const { posted } = renderPage({ path: '/capture?place=garage' });

    expect(await screen.findByText('Everything goes in Garage')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Add to Garage' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Where/ })).not.toBeInTheDocument();
    choose('shelf.jpg');
    const send = () => screen.getByRole('button', { name: 'Find what is in them' });
    await waitFor(() => expect(send()).toBeEnabled());
    fireEvent.click(send());

    await waitFor(() => expect(posted('/captures')[0]).toMatchObject({ placeId: 'garage' }));
    await waitFor(() => expect(localStorage.getItem(`inventra.capture.fromPlace`)).toContain('new'));
  });

  it('asks where once the person wants to change the place', async () => {
    renderPage({ path: '/capture?place=garage' });

    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));

    expect(screen.getByRole('textbox', { name: 'Where do they go? (optional)' })).toHaveValue('Hillside house, Garage');
  });
});
