import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import type { AlreadyHere, Capture, Proposal } from '../pages/capture/api';
import { rememberFromPlace } from '../pages/capture/fromPlace';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { clearAdded, peekAdded } from '../pages/inventory/added';
import { capture, pantry, proposal } from './captureFixtures';
import { responses } from './propertiesFixtures';

// A review of a capture that has a place, with things already in it.

const here = (productName: string, over: Partial<AlreadyHere> = {}): AlreadyHere => {
  const found = { productId: 'x', productName, held: 1, counted: false, seen: 1, blocked: null, scopePlaceId: 'pantry', ...over };
  return { toAdd: found.seen, ...found };
};
const drill = proposal('d', 1, 'Drill', { productId: 'x', alreadyHere: here('Halden drill') });
const gloves = proposal('g', 2, 'Gloves', { productId: 'y', quantity: 8, alreadyHere: here('Work gloves', { productId: 'y', held: 3, counted: true, seen: 8 }) });
const bulbs = proposal('b', 3, 'LED bulb', { heldElsewhere: 10 });
const three = (over: Partial<Capture> = {}) => capture({ proposals: [drill, gloves, bulbs], ...over });

function renderPage(first: Capture, answers: Record<string, unknown> = {}) {
  const host = createTestPlatformHost({
    permissions: ['capture:use', 'inventory:write', 'places:read'],
    features: { ai: true },
    responses: { ...responses, 'GET /captures/c1': first, ...answers },
  });
  function Address() {
    return <div data-testid="address">{useLocation().pathname}</div>;
  }
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/capture/c1']}>
        <Routes>
          <Route path="/capture/:id" element={<ReviewPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const posts = () => host.requests.filter((each) => each.method === 'POST');
  return { host, posts };
}

const block = async () => within(await screen.findByRole('region', { name: /already in Pantry/ }));

beforeEach(() => {
  localStorage.clear();
  clearAdded();
});

describe('Already here', () => {
  it('sets those things apart, and the button never counts them', async () => {
    renderPage(three());

    expect(await screen.findByRole('heading', { level: 1, name: '3 things for Pantry' })).toBeInTheDocument();
    expect(screen.getByText('All go in Pantry')).toBeInTheDocument();
    const section = await block();
    expect(section.getByText('2 things are already in Pantry')).toBeInTheDocument();
    expect(section.getByText('You have 1 here')).toBeInTheDocument();
    expect(section.getByText('You have 3 here, the photos show 8.')).toBeInTheDocument();
    const list = within(screen.getByRole('list', { name: 'What I found' }));
    expect(list.queryByRole('checkbox', { name: 'Add Drill' })).not.toBeInTheDocument();
    expect(list.getByText('You have 10 in other places')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 1 to Pantry' })).toBeEnabled();
  });

  it('words one new thing as one, on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    renderPage(three());

    expect(await screen.findByText('The new thing is selected')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('filters to new things and to what is already here', async () => {
    renderPage(three());
    const filters = within(await screen.findByRole('group', { name: 'Filter' }));

    fireEvent.click(filters.getByRole('button', { name: 'Already here 2' }));
    expect(screen.queryByRole('list', { name: 'What I found' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: /already in Pantry/ })).toBeInTheDocument();

    fireEvent.click(filters.getByRole('button', { name: 'New 1' }));
    expect(screen.queryByRole('region', { name: /already in Pantry/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Add LED bulb' })).toBeInTheDocument();
  });

  it.each([
    ['It is another: Halden drill', 'd', { action: 'another' }],
    ['Keep the new photos: Halden drill', 'd', { action: 'keep_photos' }],
    ['Set the count to 8: Work gloves', 'g', { action: 'set_count', quantity: 8 }],
    ['Add 8 more: Work gloves', 'g', { action: 'add_more', quantity: 8 }],
    ['Leave it: Work gloves', 'g', { action: 'leave' }],
  ])('sends "%s" with a key', async (name, id, body) => {
    const { posts } = renderPage(three(), { [`POST /proposals/${id}/already-here`]: three() });
    const section = await block();

    fireEvent.click(section.getByRole('button', { name }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).toEqual(body);
    expect(posts()[0]!.headers?.['Idempotency-Key']).toBeTruthy();
  });

  it('ticks the one said to be another', async () => {
    const another: Proposal = { ...drill, alreadyHere: null };
    renderPage(three(), { 'POST /proposals/d/already-here': three({ proposals: [another, gloves, bulbs] }) });

    fireEvent.click((await block()).getByRole('button', { name: 'It is another: Halden drill' }));

    expect(await screen.findByRole('button', { name: 'Add 2 to Pantry' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Add Drill' })).toBeChecked();
  });

  it('asks the question first of one that still has one', async () => {
    const asked = { ...drill, status: 'needs_answer' as const, question: { kind: 'choice' as const, text: 'Which drill?', detail: null, options: [] } };
    renderPage(capture({ proposals: [asked, gloves, bulbs] }));

    expect((await block()).getByText('1 thing is already in Pantry')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Questions 1' })).toBeInTheDocument();
  });

  it('with everything already here, offers no add', async () => {
    renderPage(capture({ proposals: [drill] }));

    expect((await block()).getByText('1 thing is already in Pantry')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add \d/ })).not.toBeInTheDocument();
  });

  it('asks once about a counted thing shown by two rows, with the numbers of both', async () => {
    const found = { productId: 'y', held: 1, counted: true, seen: 5, toAdd: 3 };
    const rows = ['g', 'h'].map((id, at) => proposal(id, at + 1, 'Washers', { productId: 'y', alreadyHere: here('Washers', found) }));
    const { posts } = renderPage(capture({ proposals: rows }), { 'POST /proposals/g/already-here': capture({ proposals: rows }) });
    const section = await block();

    expect(section.getByText('1 thing is already in Pantry')).toBeInTheDocument();
    expect(section.getAllByText('You have 1 here, the photos show 5.')).toHaveLength(1);
    expect(section.getByRole('button', { name: 'Add 3 more: Washers' })).toBeInTheDocument();
    fireEvent.click(section.getByRole('button', { name: 'Set the count to 5: Washers' }));

    await waitFor(() => expect(posts()[0]?.body).toEqual({ action: 'set_count', quantity: 5 }));
  });

  it.each([
    ['looking', 'Still looking at photos. The count can be set when they are done.', ['Add 8 more: Work gloves']],
    ['question', 'Answer the question about it first.', []],
  ] as const)('offers no count while %s', async (blocked, words, offered) => {
    renderPage(three({ proposals: [{ ...gloves, alreadyHere: { ...gloves.alreadyHere!, blocked } }] }));
    const section = await block();

    expect(section.getByText(words)).toBeInTheDocument();
    expect(section.queryByRole('button', { name: /^Set the count/ })).not.toBeInTheDocument();
    expect(section.queryAllByRole('button', { name: /^Add/ }).map((each) => each.getAttribute('aria-label'))).toEqual(offered);
  });

  it.each(['NOT_ALREADY_HERE', 'CAPTURE_NOT_COUNTED', 'ALREADY_HERE_CHANGED'])('reads the capture again when refused with %s', async (code) => {
    let asked = 0;
    renderPage(three(), {
      'GET /captures/c1': () => ((asked += 1) === 1 ? three() : three({ proposals: [drill, { ...gloves, alreadyHere: null }, bulbs] })),
      'POST /proposals/g/already-here': () => {
        throw createTestApiError(409, 'Check it again.', code, { proposalId: 'g' });
      },
    });

    fireEvent.click((await block()).getByRole('button', { name: 'Set the count to 8: Work gloves' }));

    expect(await screen.findByText('1 thing is already in Pantry')).toBeInTheDocument();
    expect(screen.getByText('Check it again.')).toBeInTheDocument();
  });

  it('says what was answered, each with its Undo', async () => {
    const left = { ...gloves, status: 'rejected' as const };
    const kept = { ...drill, status: 'accepted' as const, accepted: { acceptId: 'a1', productId: 'x', assetIds: [] } };
    const done = capture({
      proposals: [kept, left, bulbs],
      accepts: [
        { id: 'a1', action: 'keep_photos', quantity: null, proposalIds: ['d'], placeId: null, createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null },
        { id: 'a2', action: 'leave', quantity: null, proposalIds: ['g'], placeId: null, createdAt: '2027-01-01T10:02:00.000Z', undoneAt: null },
      ],
    });
    const { posts } = renderPage(done, { 'POST /captures/c1/accepts/a2/undo': three() });

    expect(await screen.findByText('Kept the new photos with Drill')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo: Left Gloves as it is' }));

    await waitFor(() => expect(posts().map((each) => each.path)).toEqual(['/captures/c1/accepts/a2/undo']));
  });

  it('says so when one turned out to be here already, and adds nothing', async () => {
    const meanwhile = three({ proposals: [drill, gloves, { ...bulbs, alreadyHere: here('LED bulb') }] });
    let asked = 0;
    renderPage(three(), {
      'GET /captures/c1': () => ((asked += 1) === 1 ? three() : meanwhile),
      'POST /captures/c1/accept': () => {
        throw createTestApiError(409, 'This is already here.', 'ALREADY_HERE', { proposalId: 'b' });
      },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 to Pantry' }));

    expect(await screen.findByText(/nothing was added/)).toBeInTheDocument();
    expect((await block()).getByText('3 things are already in Pantry')).toBeInTheDocument();
  });

  it('changes where everything goes', async () => {
    const { host } = renderPage(three(), { 'PATCH /captures/c1': three() });

    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'All go in' }), { target: { value: 'garage' } });

    await waitFor(() => expect(host.requests.find((each) => each.method === 'PATCH')?.body).toEqual({ placeId: 'garage' }));
  });
});

describe('Back to the place after adding', () => {
  const added = () => {
    const done = { ...bulbs, status: 'accepted' as const, accepted: { acceptId: 'a9', productId: 'z', assetIds: [] } };
    const accepts = [{ id: 'a9', action: null, quantity: null, proposalIds: ['b'], placeId: 'pantry', createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }];
    return { accept: { id: 'a9', items: [{ proposalId: 'b' }] }, capture: capture({ proposals: [done], accepts }) };
  };
  const answers = () => ({ 'POST /captures/c1/accept': added(), 'POST /captures/c1/accepts/a9/undo': capture() });
  const one = () => capture({ proposals: [bulbs] });

  it('returns with what was added and Undo, for a capture begun there', async () => {
    rememberFromPlace('c1');
    const { posts } = renderPage(one(), answers());

    fireEvent.click(await screen.findByRole('button', { name: `Save in ${pantry.path[0]}` }));

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/properties/h/places/pantry'));
    const message = peekAdded('pantry')!;
    expect(message).toMatchObject({ title: 'Added 1 thing', detail: 'In Pantry.' });
    await message.undo();
    expect(posts().at(-1)!.path).toBe('/captures/c1/accepts/a9/undo');
  });

  it('returns also when the last thing is decided as already here', async () => {
    rememberFromPlace('c1');
    const left = capture({
      proposals: [{ ...gloves, status: 'rejected' }],
      accepts: [{ id: 'a7', action: 'leave', quantity: null, proposalIds: ['g'], placeId: null, createdAt: '2027-01-01T10:01:00.000Z', undoneAt: null }],
    });
    const { posts } = renderPage(capture({ proposals: [gloves] }), { 'POST /proposals/g/already-here': left, 'POST /captures/c1/accepts/a7/undo': capture() });

    fireEvent.click((await block()).getByRole('button', { name: 'Leave it: Work gloves' }));

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/properties/h/places/pantry'));
    const message = peekAdded('pantry')!;
    expect(message).toMatchObject({ title: 'Work gloves was left as it is', detail: 'In Pantry.' });
    await message.undo();
    expect(posts().at(-1)!.path).toBe('/captures/c1/accepts/a7/undo');
  });

  it('stays on the review for any other capture', async () => {
    renderPage(one(), answers());

    fireEvent.click(await screen.findByRole('button', { name: `Save in ${pantry.path[0]}` }));

    expect(await screen.findByText('All done')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('/capture/c1');
  });
});
