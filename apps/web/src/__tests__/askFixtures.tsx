// A host and a stream for the Ask screen's tests. Every name is invented.
import { render } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

import type { Proposal } from '../pages/ask/api';

export const PERMISSIONS = ['ask:use', 'inventory:read', 'inventory:write', 'places:read', 'capture:use'];

export const list = (items: unknown[] = [], total = items.length) => ({ items, total, page: 1, pageSize: 20, totalPages: 1 });

export function show(element: ReactElement, { responses = {}, permissions = PERMISSIONS, ai = true, route = '/' }: { responses?: Record<string, unknown>; permissions?: string[]; ai?: boolean; route?: string } = {}) {
  const host = createTestPlatformHost({ permissions, features: { ai }, responses });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[route]}>{element}</MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

export const frame = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** A stream the test feeds by hand. */
export function stream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (made) => void (controller = made) });
  return {
    response: new Response(body, { status: 200 }),
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  };
}

export const proposal = (patch: Partial<Proposal> = {}): Proposal => ({
  id: 'p1',
  status: 'open',
  movementIds: [],
  updatedAt: '2027-01-02T10:00:00.000Z',
  expiresAt: '2099-01-01T00:00:00.000Z',
  changes: [
    { index: 0, command: { type: 'movement.use', input: { lotId: 'l1', quantity: 2 } }, subject: { name: 'Bulb' }, summary: 'Use 2 of Bulb (4 to 2)' },
    { index: 1, command: { type: 'movement.move', input: { lotId: 'l1', quantity: 2, toPlaceId: 'x' } }, subject: { name: 'Bulb' }, summary: 'Move 2 of Bulb from Utility room to Hall closet' },
  ],
  ...patch,
});
