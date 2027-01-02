import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { ProposalPage } from '../pages/ask/ProposalPage';
import { ConnectedAssistantsPage } from '../pages/assistants/ConnectedAssistantsPage';

const grant = (id: string, name: string, resource: string, scopes: string[]) => ({
  id,
  client: { name },
  resource: { id: resource },
  scopes: scopes.map((scope) => ({ id: scope })),
  createdAt: '2027-01-01T10:00:00.000Z',
  lastUsedAt: null,
});

describe('ConnectedAssistantsPage', () => {
  it('shows the address and the assistants, and disconnects one', async () => {
    const host = createTestPlatformHost({
      responses: {
        'GET /oauth/grants': [grant('g1', 'Invented assistant', 'mcp', ['inventory:read']), grant('g2', 'Something else', 'other', [])],
        'DELETE /oauth/grants/g1': {},
      },
    });
    render(
      <PlatformHostProvider host={host}>
        <ConnectedAssistantsPage />
      </PlatformHostProvider>,
    );

    expect(await screen.findByText(/Find things only/)).toBeInTheDocument();
    expect(screen.queryByText('Something else')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toHaveValue(`${window.location.origin}/api/mcp`);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Invented assistant' }));
    await waitFor(() => expect(host.requests.map((request) => `${request.method} ${request.path}`)).toContain('DELETE /oauth/grants/g1'));
  });
});

describe('ProposalPage', () => {
  it('shows the change and confirms it', async () => {
    const proposal = {
      id: 'p1',
      status: 'open',
      movementIds: [],
      changes: [{ summary: 'Add 12 AA batteries to Utility room', index: 0, command: { type: 'item.create', input: { quantity: 12, placeId: 'x' } }, subject: { name: 'AA batteries' }, places: { to: ['Utility room'] } }],
    };
    const host = createTestPlatformHost({
      permissions: ['inventory:write'],
      responses: { 'GET /proposed-changes/p1': proposal, 'POST /proposed-changes/p1/confirm': { ...proposal, status: 'confirmed' } },
    });
    render(
      <PlatformHostProvider host={host}>
        <MemoryRouter initialEntries={['/ask/proposals/p1']}>
          <Routes>
            <Route path="/ask/proposals/:id" element={<ProposalPage />} />
          </Routes>
        </MemoryRouter>
      </PlatformHostProvider>,
    );

    expect(await screen.findByText('Add 12 AA batteries to Utility room')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add 12' }));
    expect(await screen.findByText('Recorded')).toBeInTheDocument();
  });
});
