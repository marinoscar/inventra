import { act, renderHook } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import type { ReactNode } from 'react';

import { useMovement } from '../pages/inventory/actions/useMovement';

function setup(answer: unknown) {
  const host = createTestPlatformHost({ responses: { 'POST /movements/use': answer } });
  const wrapper = ({ children }: { children: ReactNode }) => <PlatformHostProvider host={host}>{children}</PlatformHostProvider>;
  /** One opened dialog. */
  const open = () => renderHook(() => useMovement(), { wrapper }).result;
  const keys = () => host.requests.map((request) => request.headers?.['Idempotency-Key']);
  return { host, open, keys };
}

const body = { lotId: 'l1', quantity: 1 };

describe('useMovement', () => {
  it('keeps the key on a retry and makes a new one when the dialog is opened again', async () => {
    let fail = true;
    const { open, keys } = setup(() => {
      if (fail) throw new Error('offline');
      return {};
    });
    const first = open();
    await act(() => first.current.record('use', body));
    expect(first.current.failure?.message).toMatch(/Could not reach the server/);
    fail = false;
    await act(() => first.current.record('use', body));
    const second = open();
    await act(() => second.current.record('use', body));

    const [a, b, c] = keys();
    expect(a).toMatch(/\S{16,}/);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it('sends once when tapped twice', async () => {
    const { host, open } = setup(() => new Promise(() => {}));
    const dialog = open();

    act(() => {
      void dialog.current.record('use', body);
      void dialog.current.record('use', body);
    });

    expect(host.requests).toHaveLength(1);
    expect(dialog.current.saving).toBe(true);
  });

  it('says what is there when there is not enough', async () => {
    const { open } = setup(() => {
      throw createTestApiError(409, 'Not enough', 'NOT_ENOUGH_STOCK', { available: 3 });
    });
    const dialog = open();

    await act(() => dialog.current.record('use', body));

    expect(dialog.current.failure).toEqual({ message: 'Not enough. There are 3 there now.', available: 3 });
  });

  it('still makes a key where randomUUID is missing (plain http)', async () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    const { open, keys } = setup({});

    const dialog = open();
    await act(() => dialog.current.record('use', body));

    expect(keys()[0]).toMatch(/^[0-9a-f]{32}$/);
    vi.unstubAllGlobals();
  });
});
