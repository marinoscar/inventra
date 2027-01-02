import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { CapturePage } from '../pages/capture/CapturePage';
import { handOver } from '../pages/capture/handoff';
import { capture } from './captureFixtures';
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
    { ...responses, 'GET /captures?status=open&pageSize=50': { items: [] }, 'POST /captures': capture({ id: 'new' }), ...answers },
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
    expect(screen.getByText('Up to 10')).toBeInTheDocument();
    await waitFor(() => expect(find()).toBeEnabled());
    fireEvent.click(find());
    await waitFor(() => expect(posted('/captures')).toEqual([{ evidenceIds: ['e1'], subject: 'one' }]));
  });

  it('starts with the last place used', async () => {
    localStorage.setItem('inventra.capture.lastPlace', 'pantry');
    renderPage();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Where do they go? (optional)' })).toHaveValue('Hillside house, Pantry'));
  });

  it('takes at most ten photos', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Choose photos' });
    choose(...Array.from({ length: 12 }, (_, i) => `photo-${i}.jpg`));
    expect(await screen.findByText('Up to 10 photos at a time.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
  });

  it('takes the photos handed over by the camera button', async () => {
    handOver([invented('from-camera.jpg')]);
    renderPage();
    expect(await screen.findByRole('listitem', { name: 'from-camera.jpg' })).toBeInTheDocument();
  });

  it('lists what still waits for the person', async () => {
    renderPage({ answers: { 'GET /captures?status=open&pageSize=50': { items: [capture()] } } });
    expect(await screen.findByRole('link', { name: /1 photo, Pantry/ })).toHaveTextContent('3 things to check');
  });

  it('asks the API for what is open, and shows all it answers', async () => {
    const old = capture({ id: 'old', status: 'failed', proposals: [] });
    const { host } = renderPage({ answers: { 'GET /captures?status=open&pageSize=50': { items: [capture(), old] } } });
    expect(await screen.findByText('Could not be looked at')).toBeInTheDocument();
    expect(host.requests.some((r) => r.path === '/captures?status=open&pageSize=50')).toBe(true);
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
});
