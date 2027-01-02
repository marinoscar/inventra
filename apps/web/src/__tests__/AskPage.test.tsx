import { act, screen, waitFor, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';

import { AskPage } from '../pages/ask/AskPage';
import { frame, list, show, stream } from './askFixtures';

const bulb = { productId: 'p1', assetId: null, name: 'LED bulb', category: null, kind: 'stock', totalQuantity: 4, unit: 'each', low: false, places: [{ id: 'g', path: ['Hill house', 'Garage'], quantity: 4 }], unplacedQuantity: 0, nextExpiry: null, lastConfirmedAt: null };

const responses = (items: unknown[] = [bulb]) => ({
  'GET /properties': list([{ id: 'h', name: 'Hill house', archivedAt: null }]),
  'GET /inventory': list(items),
  'GET /captures/to-review': { ...list(), readyCount: 0 },
  'GET /conversations': list(),
});

const ask = (text: string) => {
  const field = screen.getByRole('textbox', { name: 'Ask a question, or say what happened' });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

const done = (patch: object) => frame('done', { message: { id: 'm1', role: 'assistant', content: '', status: 'done', sources: [], moves: [], proposals: [], ...patch } });

afterEach(() => vi.unstubAllGlobals());

describe('AskPage', () => {
  it('shows the steps, then the checked answer, and announces it once', async () => {
    const answer = stream();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer.response));
    show(<AskPage />, { responses: responses() });

    ask('Where are the bulbs?');
    act(() => answer.send(frame('start', { messageId: 'm1' }) + frame('step', { index: 0, tool: 'list_place', label: 'Looked in a place', outcome: 'ok' })));
    expect(await screen.findByText('Looked in a place')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();

    act(() => {
      answer.send(frame('delta', { text: 'There are **4**.' }) + done({ content: 'There are **4**.', sources: [{ type: 'product', id: 'p1', name: 'LED bulb' }] }));
      answer.end();
    });
    expect(await screen.findByRole('link', { name: 'LED bulb' })).toHaveAttribute('href', '/inventory/products/p1');
    const live = screen.getAllByRole('status').filter((node) => node.getAttribute('aria-live') === 'polite');
    expect(live.map((node) => node.textContent)).toContain('There are **4**.');
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('stops an answer through the API', async () => {
    const answer = stream();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer.response));
    const host = show(<AskPage />, { responses: { ...responses(), 'POST /messages/m1/stop': {} } });

    ask('Anything?');
    act(() => answer.send(frame('start', { messageId: 'm1' })));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument());
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop' })));
    expect(host.requests.map((request) => `${request.method} ${request.path}`)).toContain('POST /messages/m1/stop');
    act(() => {
      answer.send(done({ status: 'stopped' }));
      answer.end();
    });
    expect((await screen.findAllByText('Stopped.')).length).toBeGreaterThan(0);
  });

  it('keeps what arrived when the connection is lost, and offers to try again', async () => {
    const answer = stream();
    const fetch = vi.fn().mockResolvedValue(answer.response);
    vi.stubGlobal('fetch', fetch);
    show(<AskPage />, { responses: responses() });

    ask('Anything?');
    await act(async () => {
      answer.send(frame('start', { messageId: 'm1' }) + frame('delta', { text: 'Half an answer' }));
      answer.end();
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The connection was lost.');
    expect(screen.getByText('Half an answer')).toBeInTheDocument();
    fetch.mockResolvedValue(stream().response);
    await act(async () => void fireEvent.click(within(alert).getByRole('button', { name: 'Try again' })));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('has the search field instead of the composer with AI off, and the lists still work', async () => {
    show(<AskPage />, { responses: responses(), ai: false });

    expect(screen.getByRole('searchbox', { name: 'Search your things' })).toBeInTheDocument();
    expect(screen.getByText(/AI is off/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
    expect((await screen.findAllByRole('link', { name: /LED bulb/ })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('region', { name: 'Needs attention' }).length).toBeGreaterThan(0);
  });

  it('turns to search when the API says AI is off', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ details: { reason: 'AI_DISABLED' } }), { status: 403 })));
    show(<AskPage />, { responses: responses() });
    ask('Anything?');
    expect(await screen.findByRole('searchbox', { name: 'Search your things' })).toBeInTheDocument();
  });

  it('offers questions from what the household has', async () => {
    show(<AskPage />, { responses: responses() });
    expect(await screen.findByRole('button', { name: 'Where is my LED bulb?' })).toBeInTheDocument();
    expect(screen.getByText('Hill house. 1 thing.')).toBeInTheDocument();
  });

  it('points an empty household to setup, with no example questions', async () => {
    show(<AskPage />, { responses: responses([]) });
    expect(await screen.findByText(/Nothing is recorded yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set up' })).toHaveAttribute('href', '/properties');
    expect(screen.queryByRole('button', { name: /Where is my/ })).not.toBeInTheDocument();
  });
});
