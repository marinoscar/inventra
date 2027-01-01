import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { ItemPage } from '../pages/inventory/ItemPage';
import { drill } from './itemFixtures';
import { evidence, picture } from './pictureFixtures';

const LIST = 'GET /evidence?productId=drill&pageSize=100';
const PUT = 'PUT /inventory/products/drill/main-picture';
const items = [
  evidence('bench', { title: 'Photo of the drill on the bench' }, { isMain: true }),
  evidence('label', { title: 'Photo of the label' }),
  evidence('invoice', { title: null, kind: 'invoice', mimeType: 'application/pdf', picture: null }),
];

function open({ permissions = ['inventory:read', 'inventory:write'], answers = {} as Record<string, unknown> } = {}) {
  let main = 'bench';
  const host = createTestPlatformHost({
    permissions,
    responses: {
      'GET /movements': { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 },
      'GET /products/drill': () => drill({ picture: picture(main) }),
      [LIST]: { items },
      [PUT]: (request: { body?: unknown }) => {
        main = (request.body as { evidenceId: string }).evidenceId;
        return {};
      },
      ...answers,
    },
  });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/inventory/products/drill']}>
        <Routes>
          <Route path="inventory/products/:id" element={<ItemPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const puts = () => host.requests.filter((r) => r.method === 'PUT').map((r) => r.body);
  return { host, puts };
}

const viewer = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Open pictures' }));
  const dialog = screen.getByRole('dialog', { name: 'Pictures of Invented drill' });
  await within(dialog).findByText('1 of 3');
  return dialog;
};
const key = (dialog: HTMLElement, name: string) => fireEvent.keyDown(dialog, { key: name });
const use = (dialog: HTMLElement) => within(dialog).queryByRole('button', { name: 'Use as main picture' });

describe('PictureViewer', () => {
  it('turns with the arrows, zooms with + and -, and closes with Escape', async () => {
    open();
    const dialog = await viewer();
    expect(within(dialog).getByText('Main picture')).toBeInTheDocument();
    expect(within(dialog).getByText(/Added Dec 14.*swipe for the next/)).toBeInTheDocument();

    key(dialog, 'ArrowRight');
    expect(within(dialog).getByText('2 of 3')).toBeInTheDocument();
    expect(within(dialog).getByText('Main')).toBeInTheDocument();
    key(dialog, '+');
    expect(within(dialog).getByTestId('stage')).toHaveAttribute('data-zoom', '1.5');
    key(dialog, '-');
    expect(within(dialog).getByTestId('stage')).toHaveAttribute('data-zoom', '1');
    key(dialog, 'ArrowLeft');
    key(dialog, 'ArrowLeft');
    expect(within(dialog).getByText('3 of 3')).toBeInTheDocument();
    key(dialog, 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('swipes to the next and zooms on a double tap', async () => {
    open();
    const dialog = await viewer();
    const stage = () => within(dialog).getByTestId('stage');
    const tap = () => {
      fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 100, clientY: 100 });
      fireEvent.pointerUp(stage(), { pointerId: 1, clientX: 100, clientY: 100 });
    };

    fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(stage(), { pointerId: 1, clientX: 100, clientY: 100 });
    expect(within(dialog).getByText('2 of 3')).toBeInTheDocument();
    tap();
    tap();
    expect(stage()).toHaveAttribute('data-zoom', '2.5');
  });

  it('makes another photo the main one in two presses, shows it at once, and undoes it', async () => {
    const { puts } = open();
    const dialog = await viewer();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Show Photo of the label' }));
    fireEvent.click(use(dialog)!);

    expect(within(dialog).getByText('Main picture')).toBeInTheDocument();
    expect(await within(dialog).findByText('Main picture changed')).toBeInTheDocument();
    expect(puts()).toEqual([{ evidenceId: 'label' }]);
    expect(use(dialog)).not.toBeInTheDocument();
    // The item's own top picture is the new one.
    await waitFor(() => expect(document.querySelector('[data-picture-state] img[alt="Invented drill"]')).toHaveAttribute('src', expect.stringContaining('label')));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(puts()).toEqual([{ evidenceId: 'label' }, { evidenceId: 'bench' }]));
    expect(use(dialog)).toBeInTheDocument();
  });

  it('keeps Undo at hand after the viewer is closed', async () => {
    const { puts } = open();
    const dialog = await viewer();
    key(dialog, 'ArrowRight');
    fireEvent.click(use(dialog)!);
    await within(dialog).findByText('Main picture changed');

    key(dialog, 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(puts()).toHaveLength(2));
  });

  it('says when the change was refused and keeps the old one', async () => {
    open({
      answers: {
        [PUT]: () => {
          throw createTestApiError(403, 'Not allowed');
        },
      },
    });
    const dialog = await viewer();
    key(dialog, 'ArrowRight');
    fireEvent.click(use(dialog)!);

    expect(await within(dialog).findByText('The main picture did not change. Not allowed')).toBeInTheDocument();
    expect(use(dialog)).toBeInTheDocument();
  });

  it('never offers a document as the main picture', async () => {
    open();
    const dialog = await viewer();
    key(dialog, 'ArrowLeft');

    expect(within(dialog).getByText('3 of 3')).toBeInTheDocument();
    expect(use(dialog)).not.toBeInTheDocument();
  });

  it('shows a reader no buttons that change anything', async () => {
    open({ permissions: ['inventory:read'] });
    const dialog = await viewer();
    key(dialog, 'ArrowRight');

    expect(use(dialog)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Adjust frame' })).not.toBeInTheDocument();
  });

  it('shows the main picture, with Retry, when the list does not load', async () => {
    open({
      answers: {
        [LIST]: () => {
          throw createTestApiError(500, 'Away');
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Open pictures' }));
    const dialog = screen.getByRole('dialog');

    expect(await within(dialog).findByText('The other pictures did not load. Away')).toBeInTheDocument();
    expect(within(dialog).getByText('1 of 1')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('adjusts the frame and saves the focus only', async () => {
    const { host } = open({ answers: { 'PATCH /evidence/bench/focus': evidence('bench') } });
    const dialog = await viewer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adjust frame' }));
    const adjust = screen.getByRole('dialog', { name: 'Adjust frame' });

    fireEvent.keyDown(within(adjust).getByRole('group', { name: 'List frame, 1:1' }), { key: 'ArrowRight' });
    fireEvent.click(within(adjust).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Adjust frame' })).not.toBeInTheDocument());
    const patch = host.requests.find((r) => r.method === 'PATCH')!;
    const { focus } = patch.body as { focus: { x: number; w: number } };
    expect(Object.keys(patch.body as object)).toEqual(['focus']);
    expect(focus.x + focus.w / 2).toBeGreaterThan(0.5);
  });

  it('resets the frame to no focus', async () => {
    const { host } = open({ answers: { 'PATCH /evidence/bench/focus': evidence('bench') } });
    const dialog = await viewer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adjust frame' }));
    const adjust = screen.getByRole('dialog', { name: 'Adjust frame' });
    fireEvent.click(within(adjust).getByRole('button', { name: 'Reset' }));
    fireEvent.click(within(adjust).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(host.requests.some((r) => r.method === 'PATCH')).toBe(true));
    expect(host.requests.find((r) => r.method === 'PATCH')!.body).toEqual({ focus: null });
  });
});
