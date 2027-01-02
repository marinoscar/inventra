import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { ReviewListPage } from '../pages/review/ReviewListPage';
import { batch, toReview } from './reviewFixtures';

const FIRST = 'GET /captures/to-review?page=1&pageSize=20';

const ready = batch('a', { counts: { total: 34, open: 34, ready: 31, questions: 3, accepted: 0, alreadyHere: 0 } });
const started = batch('b', { counts: { total: 24, open: 9, ready: 9, questions: 0, accepted: 15, alreadyHere: 0 } });
const working = batch('c', { section: 'working', place: null, photoCount: 36, progress: { donePhotos: 14, totalPhotos: 36, found: 22 } });
const queued = batch('d', { section: 'working', place: null, photoCount: 3, waiting: true, progress: { donePhotos: 0, totalPhotos: 3, found: 0 } });
const stuck = batch('e', { section: 'needs_hand', progress: { donePhotos: 10, totalPhotos: 12, found: 9 }, failed: { photos: 2, code: 'UNREADABLE_RESULT' }, counts: { total: 9, open: 9, ready: 9, questions: 0, accepted: 0, alreadyHere: 0 } });

function renderPage(answers: Record<string, unknown>, entry = '/review') {
  const host = createTestPlatformHost({ permissions: ['capture:use'], responses: answers });
  function Address() {
    return <div data-testid="address">{useLocation().search}</div>;
  }
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/review" element={<ReviewListPage />} />
        </Routes>
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const posted = () => host.requests.filter((r) => r.method === 'POST').map((r) => r.path);
  return { host, posted };
}

const section = (name: string) => within(screen.getByRole('region', { name }));

describe('ReviewListPage', () => {
  it('lists one entry per batch under Ready for you, Still working and Needs a hand', async () => {
    renderPage({ [FIRST]: toReview([ready, started, working, queued, stuck]) });
    expect(await screen.findByRole('heading', { level: 1, name: 'To review' })).toBeInTheDocument();
    expect(screen.getByText('What Inventra found. Nothing is in your inventory until you add it.')).toBeInTheDocument();

    const forYou = section('Ready for you');
    expect(forYou.getByRole('link', { name: /Garage, 34 things/ })).toHaveTextContent('12 photos, Jan 1. 3 questions');
    expect(forYou.getByRole('link', { name: /Garage, 9 things left/ })).toHaveTextContent('12 photos. You added 15 of 24');
    expect(forYou.getByRole('link', { name: /34 things/ })).toHaveAttribute('href', '/capture/a');

    const still = section('Still working');
    expect(still.getByRole('link', { name: /36 photos, no place yet/ })).toHaveTextContent('14 of 36 done. 22 things so far');
    expect(still.getByRole('progressbar', { name: 'Progress of 36 photos, no place yet' })).toHaveAttribute('aria-valuenow', '39');
    expect(still.getByRole('link', { name: /3 photos/ })).toHaveTextContent('Waiting its turn');
    expect(still.getAllByRole('progressbar')).toHaveLength(1);

    const hand = section('Needs a hand');
    expect(hand.getByRole('link', { name: /2 photos could not be read/ })).toHaveTextContent('The answer could not be read. The other 10 are ready');
    expect(hand.getByRole('link', { name: 'Retake' })).toHaveAttribute('href', '/capture?place=garage');
  });

  it('tries again or dismisses, and asks for the list again', async () => {
    let calls = 0;
    const { posted } = renderPage({
      [FIRST]: () => toReview((calls += 1) === 1 ? [stuck] : [ready]),
      'POST /captures/e/retry': {},
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Try again/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Needs a hand' })).not.toBeInTheDocument());
    expect(posted()).toEqual(['/captures/e/retry']);
  });

  it('dismisses what could not be read, and says when that is refused', async () => {
    const { posted } = renderPage({
      [FIRST]: toReview([stuck]),
      'POST /captures/e/dismiss-failed': () => {
        throw createTestApiError(409, 'It is being read again.', 'CAPTURE_STATE');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Dismiss/ }));
    expect(await screen.findByText('It is being read again.')).toBeInTheDocument();
    expect(posted()).toEqual(['/captures/e/dismiss-failed']);
  });

  it('offers "Try the rest again" after the AI limit', async () => {
    renderPage({ [FIRST]: toReview([{ ...stuck, failed: { photos: 2, code: 'AI_LIMIT_REACHED' } }]) });
    expect(await screen.findByRole('button', { name: /^Try the rest again/ })).toBeInTheDocument();
  });

  it('is paged by the server', async () => {
    const { host } = renderPage({
      [FIRST]: toReview([ready], { total: 21, totalPages: 2 }),
      'GET /captures/to-review?page=2&pageSize=20': toReview([started], { total: 21, page: 2, totalPages: 2 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Go to page 2' }));
    expect(await screen.findByRole('link', { name: /9 things left/ })).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('?page=2');
    expect(host.requests.map((r) => r.path)).toContain('/captures/to-review?page=2&pageSize=20');
  });

  it('a batch that needs a hand while the rest is read says only what is ready, and is asked again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reading = { ...stuck, progress: { donePhotos: 5, totalPhotos: 12, found: 9 } };
    const { host } = renderPage({ [FIRST]: toReview([reading]) });
    expect(await screen.findByRole('link', { name: /2 photos could not be read/ })).toHaveTextContent('5 are ready so far');
    await vi.advanceTimersByTimeAsync(5100);
    expect(host.requests.length).toBeGreaterThan(1);
    vi.useRealTimers();
  });

  it('never shows an older answer over a newer one', async () => {
    let calls = 0;
    let late: (value: unknown) => void = () => undefined;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPage({
      // The first poll is slow: its answer arrives after that of the dismiss.
      [FIRST]: () => {
        calls += 1;
        if (calls === 1) return toReview([working, stuck]);
        if (calls === 2) return new Promise((resolve) => (late = resolve));
        return toReview([ready]);
      },
      'POST /captures/e/dismiss-failed': {},
    });
    await screen.findByRole('region', { name: 'Needs a hand' });
    await vi.advanceTimersByTimeAsync(5100);
    fireEvent.click(screen.getByRole('button', { name: /^Dismiss/ }));
    await screen.findByRole('region', { name: 'Ready for you' });
    expect(calls).toBe(3);
    await act(async () => {
      late(toReview([stuck]));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.queryByRole('region', { name: 'Needs a hand' })).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('says what to do when nothing waits', async () => {
    renderPage({ [FIRST]: toReview() });
    expect(await screen.findByText(/Nothing to review/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Capture' })).toHaveAttribute('href', '/capture');
  });

  it('says what failed and offers Retry', async () => {
    let calls = 0;
    renderPage({
      [FIRST]: () => {
        if ((calls += 1) === 1) throw createTestApiError(500, 'The server is busy.');
        return toReview([ready]);
      },
    });
    expect(await screen.findByText(/The list did not load. The server is busy./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: 'Ready for you' })).toBeInTheDocument();
  });

  it('shows only the batches of the place it was opened from', async () => {
    const asked = 'GET /captures/to-review?page=1&pageSize=20&placeId=garage';
    renderPage({ [asked]: toReview([ready]) }, '/review?placeId=garage');

    expect(await screen.findByText('Only what goes in Garage.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show all' })).toHaveAttribute('href', '/review');
  });
});
