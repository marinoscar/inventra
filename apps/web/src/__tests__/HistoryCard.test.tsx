import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';

import { HistoryCard } from '../pages/inventory/HistoryCard';
import type { PlaceRef } from '../pages/inventory/itemApi';
import type { HistorySubject } from '../pages/inventory/movementApi';
import { closet, history, line, movement, shelfB } from './itemFixtures';

const cabin: PlaceRef = { id: 'st', propertyId: 'c', propertyName: 'Lake cabin', path: ['Storage'] };

function renderCard(
  answer: unknown,
  subject: HistorySubject = { productId: 'bulb' },
  { permissions = ['inventory:read'], answers = {} as Record<string, unknown> } = {},
) {
  const host = createTestPlatformHost({ permissions, responses: { 'GET /movements': answer, ...answers } });
  const onChanged = vi.fn();
  render(
    <PlatformHostProvider host={host}>
      <HistoryCard subject={subject} unit="each" onChanged={onChanged} />
    </PlatformHostProvider>,
  );
  return Object.assign(host, { onChanged });
}

const writer = (answers: Record<string, unknown> = {}) => ({ permissions: ['inventory:read', 'inventory:write'], answers });
const posts = (host: ReturnType<typeof renderCard>) => host.requests.filter((r) => r.method === 'POST');

const rows = async () => {
  await screen.findAllByRole('listitem');
  return screen.getAllByRole('listitem').map((row) => row.textContent);
};

describe('HistoryCard', () => {
  it('says each kind of entry in plain words, newest first', async () => {
    renderCard(
      history([
        movement({ id: 'm5', kind: 'use', quantity: 2, lines: [line({ delta: -2, toPlace: null, fromPlace: closet })] }),
        movement({ id: 'm4' }),
        movement({ id: 'm3', kind: 'move', quantity: 4, lines: [line({ delta: -4, fromPlace: closet, toPlace: null }), line({ delta: 4, fromPlace: null, toPlace: cabin })] }),
        movement({ id: 'm2', kind: 'adjust', quantity: 6, lines: [line({ delta: -1, balanceAfter: 6, toPlace: null, fromPlace: closet })] }),
        movement({ id: 'm1', kind: 'dispose', quantity: 1, note: 'Cracked', lines: [line({ delta: -1, toPlace: null, fromPlace: shelfB })] }),
      ]),
    );

    expect(await rows()).toEqual([
      'Used 2Hall closetDec 12, 2026',
      'Added 4Utility room, Shelf BDec 12, 2026',
      'Moved 4 to Lake cabinFrom Hall closetDec 12, 2026',
      'Count fixed, 7 to 6Hall closetDec 12, 2026',
      'Got rid of 1Utility room, Shelf B. CrackedDec 12, 2026',
    ]);
    expect(screen.queryByText(/movement/i)).not.toBeInTheDocument();
  });

  it('asks for the product and says nothing has happened yet', async () => {
    const host = renderCard(history([]));

    expect(await screen.findByText(/Nothing has happened yet/)).toBeInTheDocument();
    expect(host.requests[0]!.path).toBe('/movements?productId=bulb&page=1&pageSize=10');
  });

  it('speaks of one tracked thing without counting it', async () => {
    const host = renderCard(
      history([movement({ kind: 'move', quantity: 1, lines: [line({ lotId: null, assetId: 'a1', delta: 0, fromPlace: closet, toPlace: shelfB })] })]),
      { assetId: 'a1' },
    );

    expect(await rows()).toEqual([expect.stringContaining('Moved to Utility room, Shelf BFrom Hall closet')]);
    expect(host.requests[0]!.path).toContain('assetId=a1');
  });

  it('shows loading', () => {
    renderCard(() => new Promise(() => {}));

    expect(screen.getByRole('progressbar', { name: 'Loading history' })).toBeInTheDocument();
  });

  it('says what failed and retries', async () => {
    let fail = true;
    renderCard(() => {
      if (fail) throw createTestApiError(500, 'The database is away');
      return history([movement()]);
    });

    expect(await screen.findByText('The database is away')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Added 4')).toBeInTheDocument();
  });

  it('shows older entries a page at a time', async () => {
    const host = renderCard((request: { path: string }) =>
      request.path.includes('page=2')
        ? history([movement({ id: 'old', quantity: 7 })], { page: 2, totalPages: 2, total: 2 })
        : history([movement()], { totalPages: 2, total: 2 }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));

    expect(await screen.findByText('Added 7')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'History' })).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
    expect(host.requests).toHaveLength(2);
  });

  it('offers Undo only on what can still be undone, and only to a writer', async () => {
    const items = [movement({ id: 'a' }), movement({ id: 'b', undoable: false })];
    renderCard(history(items), { productId: 'bulb' }, writer());

    expect(await screen.findAllByRole('button', { name: /^Undo/ })).toHaveLength(1);
  });

  it('shows no Undo to a viewer', async () => {
    renderCard(history([movement()]));

    await screen.findByText('Added 4');
    expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument();
  });

  it('undoes with an idempotency key and asks for a reload', async () => {
    const host = renderCard(history([movement()]), { productId: 'bulb' }, writer({ 'POST /movements/m1/undo': {} }));

    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Added 4' }));

    await waitFor(() => expect(host.onChanged).toHaveBeenCalled());
    expect(posts(host).map((r) => r.path)).toEqual(['/movements/m1/undo']);
    expect(posts(host)[0]!.headers?.['Idempotency-Key']).toMatch(/\S{16,}/);
    // Never no body: retried after a token refresh, that is an empty JSON body, which the server refuses.
    expect(posts(host)[0]!.body).toEqual({});
  });

  it('says why an undo is not possible, and keeps the key on another try', async () => {
    const host = renderCard(
      history([movement()]),
      { productId: 'bulb' },
      writer({
        'POST /movements/m1/undo': () => {
          throw createTestApiError(409, '2 of these were used on Dec 14.', 'UNDO_NOT_POSSIBLE');
        },
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Added 4' }));
    expect(await screen.findByText('2 of these were used on Dec 14.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo: Added 4' }));

    await waitFor(() => expect(posts(host)).toHaveLength(2));
    expect(posts(host)[1]!.headers).toEqual(posts(host)[0]!.headers);
  });

  it('marks an undone entry and leads to its reversal', async () => {
    renderCard(
      history([
        movement({ id: 'back', kind: 'use', quantity: 4, undoesId: 'm1', undoable: false, lines: [line({ delta: -4, toPlace: null, fromPlace: shelfB })] }),
        movement({ undoneById: 'back', undoable: false }),
      ]),
      { productId: 'bulb' },
      writer(),
    );

    expect(await screen.findByText('Undone: 4 taken off')).toBeInTheDocument();
    const marker = screen.getByRole('link', { name: 'Undone' });
    expect(marker).toHaveAttribute('href', '#history-back');
    fireEvent.click(marker);
    expect(document.activeElement).toHaveAttribute('id', 'history-back');
    expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument();
  });
});
