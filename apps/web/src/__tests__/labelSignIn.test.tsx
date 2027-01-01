// A scanned label opened signed out: the platform's RequireAuth, LoginPage and
// AuthCallbackPage must bring the person back to /l/<code>. This renders the
// REAL app root; only the network and the browser's navigation are stubbed.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';

import App from '../App';
import { setupSlices } from '../slices/manifest';

// As main.tsx does before the first render.
setupSlices();

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

function Address() {
  return <div data-testid="address">{useLocation().pathname}</div>;
}

const app = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Address />
    </MemoryRouter>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('signing in from a scanned label', () => {
  it('returns to the same /l/ address', async () => {
    let signedIn = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        // The live notification stream stays open (a 401 there would reconnect in a loop).
        if (url.includes('/notifications/stream')) return new Promise<Response>(() => {});
        if (url.endsWith('/auth/providers')) return json({ data: { providers: [{ name: 'google', enabled: true }] } });
        if (url.endsWith('/auth/refresh')) return signedIn ? json({ data: { accessToken: 't', expiresIn: 900 } }) : json({}, 401);
        if (url.endsWith('/auth/me')) return signedIn ? json({ data: { id: 'u', email: 'a@example.test', roles: [], permissions: ['places:read'] } }) : json({}, 401);
        if (url.includes('/places/by-label/ABC123')) return json({ message: 'Not found' }, 404);
        return json({}, signedIn ? 404 : 401);
      }),
    );
    vi.stubGlobal('location', { ...window.location, href: 'http://localhost/login' });

    const first = app('/l/ABC123');
    const google = await screen.findByRole('button', { name: /google/i });
    expect(screen.getByTestId('address')).toHaveTextContent('/login');
    fireEvent.click(google);
    expect(window.location.href).toBe('/api/auth/google');
    expect(sessionStorage.getItem('auth_return_url')).toBe('/l/ABC123');
    first.unmount();

    // Google sends the browser back to the callback with a token: a fresh page load.
    signedIn = true;
    app('/auth/callback?token=t');

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/l/ABC123'));
    // And the label is looked up there.
    expect(await screen.findByText(/^Not found\./, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(sessionStorage.getItem('auth_return_url')).toBeNull();
  });
});
