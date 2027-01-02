import { act, fireEvent, screen } from '@testing-library/react';
import { createTestApiError } from '@marinoscar/platform-web/testing';

import { ProposedChangesCard } from '../pages/ask/ProposedChangesCard';
import { proposal, show } from './askFixtures';

const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const card = (responses: Record<string, unknown> = {}, permissions?: string[]) =>
  show(<ProposedChangesCard proposal={proposal()} onChanged={() => undefined} />, { responses, permissions });

describe('ProposedChangesCard', () => {
  it('lists each change of an open proposal, and the button says what it does', () => {
    card();
    expect(screen.getByRole('heading', { name: 'Two changes to confirm' })).toBeInTheDocument();
    expect(screen.getByText('Use 2 of Bulb (4 to 2)')).toBeInTheDocument();
    for (const name of ['Record both', 'Edit', 'Dismiss']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('shows success only once the API confirmed, with Undo', async () => {
    const host = card({ 'POST /proposed-changes/p1/confirm': proposal({ status: 'confirmed', movementIds: ['v1', 'v2'] }) });
    expect(screen.queryByText('Recorded 2 changes')).not.toBeInTheDocument();
    await press('Record both');
    expect(screen.getByText('Recorded 2 changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(host.requests).toHaveLength(1);
    // The revision on the screen goes with the confirmation.
    expect(host.requests[0]).toMatchObject({ body: { updatedAt: '2027-01-02T10:00:00.000Z' } });
  });

  it('shows the new numbers of a stale proposal for another confirmation', async () => {
    const fresh = proposal();
    fresh.changes[0]!.summary = 'Use 2 of Bulb (3 to 1)';
    card({
      'POST /proposed-changes/p1/confirm': () => {
        throw createTestApiError(409, 'Changed', 'PROPOSAL_STALE', { proposal: fresh });
      },
    });
    await press('Record both');
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing was recorded');
    expect(screen.getByText('Use 2 of Bulb (3 to 1)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record both' })).toBeEnabled();
  });

  it('says why a confirmation failed and keeps the card', async () => {
    card({
      'POST /proposed-changes/p1/confirm': () => {
        throw createTestApiError(409, 'Not enough', 'NOT_ENOUGH_STOCK');
      },
    });
    await press('Record both');
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough');
    expect(screen.queryByText('Recorded 2 changes')).not.toBeInTheDocument();
  });

  it('asks for a place, and offers no writing to someone who may not write', () => {
    const gloves = proposal({ changes: [{ index: 0, command: { type: 'item.create', input: { quantity: 2 } }, subject: { name: 'Gloves' }, summary: 'Add 2 of Gloves' }] });
    show(<ProposedChangesCard proposal={gloves} onChanged={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Choose a place' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 2' })).toBeInTheDocument();
  });

  it('has no buttons without inventory:write', () => {
    card({}, ['ask:use']);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
