// "Still missing" and the review of what added files say (#62). Invented data.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter } from 'react-router-dom';

import { useCompletion } from '../pages/inventory/CompletionCard';

const answer = {
  missing: [{ key: 'serialNumber', label: 'Serial number' }],
  completion: {
    id: 'c1', status: 'done', evidenceIds: ['e1'], different: null, otherLines: 0,
    details: [
      { keys: ['model'], label: 'Model', value: 'HD-18', question: null, evidenceId: 'e1', page: 1, from: 'Label photo' },
      {
        keys: ['attributes.voltage'], label: 'Voltage', value: '18 V', evidenceId: 'e1', page: 1, from: 'Label photo',
        question: { title: 'Which voltage is right?', text: 'You said 20 V. The label says 18 V.', take: '18 V, as on the label', keep: 'Keep 20 V' },
      },
    ],
  },
};

function Card() {
  return <>{useCompletion({ productId: 'p1', name: 'Cordless drill', canWrite: true, onAdded: () => undefined, onFiles: () => undefined }).card}</>;
}

it('shows what is missing, asks about a conflict and adds only what is ticked', async () => {
  const host = createTestPlatformHost({
    permissions: ['capture:use', 'inventory:write'],
    responses: { 'GET /products/p1/completion': answer, 'POST /completions/c1/accept': answer },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter>
        <Card />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  expect(await screen.findByText('2 details to add')).toBeInTheDocument();
  expect(screen.getByText('Serial number')).toBeInTheDocument();
  expect(screen.getByText('You said 20 V. The label says 18 V.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 detail' }));
  await waitFor(() => expect(host.requests.find((request) => request.method === 'POST')!.body).toEqual({ fields: ['model'], keep: [], edits: {} }));
});
