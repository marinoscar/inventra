import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';

import { Picture, type PictureProps } from '../pictures/Picture';
import { evidence, picture } from './pictureFixtures';

function draw(props: Partial<PictureProps> = {}, answers: Record<string, unknown> = {}) {
  const host = createTestPlatformHost({ permissions: [], responses: answers });
  const { container } = render(
    <PlatformHostProvider host={host}>
      <Picture picture={picture('drill')} alt="Invented drill" use="list" {...props} />
    </PlatformHostProvider>,
  );
  const state = () => container.querySelector('[data-picture-state]')!.getAttribute('data-picture-state');
  return { host, state };
}

const image = () => screen.getByRole<HTMLImageElement>('img', { name: 'Invented drill' });

describe('Picture', () => {
  it('holds the space while loading, offers every size and loads only when near', () => {
    const { state } = draw({ use: 'card' });

    expect(state()).toBe('loading');
    expect(image()).toHaveAttribute('loading', 'lazy');
    expect(image().getAttribute('srcset')).toBe(
      'https://files.example/drill-320 320w, https://files.example/drill-960 960w, https://files.example/drill-1920 1920w',
    );
    fireEvent.load(image());
    expect(state()).toBe('loaded');
  });

  it('crops around the focus', () => {
    draw({ picture: picture('drill', { width: 1600, height: 800, focus: { x: 0.7, y: 0.2, w: 0.3, h: 0.6 } }) });

    expect(image()).toHaveStyle({ width: '200%', height: '100%', left: '-100%' });
  });

  it('stands the category icon in for no picture, and for one with no preview yet', () => {
    expect(draw({ picture: null }).state()).toBe('none');
    expect(screen.getByRole('img', { name: 'Invented drill' }).tagName).toBe('DIV');
    expect(screen.getByRole('img').querySelector('svg')).toBeInTheDocument();
  });

  it('draws no image while all links are empty', () => {
    expect(draw({ picture: picture('x', { urls: { '320': null, '960': null, '1920': null } }) }).state()).toBe('none');
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows a white backdrop whole, on white', () => {
    draw({ picture: picture('drill', { backdrop: 'white' }) });

    expect(image()).toHaveStyle({ objectFit: 'contain' });
    expect(image().parentElement).toHaveStyle({ backgroundColor: '#fff' });
  });

  it('shows the top of a document when small and the whole page when large', () => {
    const page = picture('drill', { width: 800, height: 1600 });
    draw({ picture: page, document: true });
    expect(image()).toHaveStyle({ top: '0%', height: '200%' });
  });

  it('shows the whole page of a large document', () => {
    draw({ picture: picture('drill', { width: 800, height: 1600 }), document: true, use: 'whole' });
    expect(image()).toHaveStyle({ objectFit: 'contain' });
  });

  it('fetches an expired link again once, without the person noticing', async () => {
    const fresh = evidence('drill', { picture: picture('drill', { urls: { '320': 'https://files.example/new-320', '960': null, '1920': null } }) });
    const { host, state } = draw({}, { 'GET /evidence/drill': fresh });

    fireEvent.error(image());

    await waitFor(() => expect(image()).toHaveAttribute('src', 'https://files.example/new-320'));
    expect(screen.queryByRole('button', { name: /Try again/ })).not.toBeInTheDocument();
    expect(host.requests.map((r) => r.path)).toEqual(['/evidence/drill']);

    // The second failure is said, not retried.
    fireEvent.error(image());
    expect(state()).toBe('failed');
    expect(host.requests).toHaveLength(1);
  });

  it('keeps what is drawn when an answer brings new links to the same sizes', () => {
    const host = createTestPlatformHost({ permissions: [], responses: {} });
    const signed = (n: number) => picture('drill', { urls: { '320': `https://files.example/sig-${n}`, '960': null, '1920': null } });
    const at = (n: number) => (
      <PlatformHostProvider host={host}>
        <Picture picture={signed(n)} alt="Invented drill" use="list" />
      </PlatformHostProvider>
    );
    const view = render(at(1));
    const drawn = image();
    view.rerender(at(2));
    expect(image()).toBe(drawn);
    expect(image()).toHaveAttribute('src', 'https://files.example/sig-1');
  });

  it('says it could not load, and tries again when asked', async () => {
    let up = false;
    const { state } = draw(
      { use: 'card' },
      {
        'GET /evidence/drill': () => {
          if (!up) throw createTestApiError(404, 'Not found');
          return evidence('drill');
        },
      },
    );
    fireEvent.error(image());
    expect(await screen.findByText('Could not load')).toBeInTheDocument();
    expect(state()).toBe('failed');

    up = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(image()).toBeInTheDocument());
  });
});

describe('what a 3x phone downloads for a card', () => {
  /** The browser's choice: the first entry at least `sizes` x density wide, else the largest. */
  function chosen(over: Parameters<typeof picture>[1]) {
    draw({ use: 'card', picture: picture('drill', over) });
    const slot = Number(/^\(max-width: 600px\) (\d+)px/.exec(image().getAttribute('sizes')!)![1]);
    const entries = image()
      .getAttribute('srcset')!
      .split(', ')
      .map((entry) => entry.split(' '))
      .map(([url, w]) => ({ url: url!, width: parseInt(w!, 10) }));
    return (entries.find((entry) => entry.width >= slot * 3) ?? entries.at(-1)!).url.split('-').at(-1);
  }

  it.each([
    ['4:3', 4000, 3000],
    ['3:2', 3000, 2000],
    ['16:9', 3840, 2160],
    ['2:1', 4000, 2000],
    ['square', 2000, 2000],
    ['3:4', 3000, 4000],
    ['9:16', 1080, 1920],
  ])('is the 960 for a %s photo', (_name, width, height) => {
    expect(chosen({ width, height })).toBe('960');
  });

  it('is the 960 for a photo with an automatic frame, and on a white backdrop', () => {
    expect(chosen({ focus: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }, backdrop: 'white' })).toBe('960');
  });

  it('is the 1920 where the card needs it: a panorama', () => {
    expect(chosen({ width: 6000, height: 1500 })).toBe('1920');
  });

  it('is the 1920 for a frame zoomed far in', () => {
    expect(chosen({ focus: { x: 0.45, y: 0.45, w: 0.1, h: 0.1 } })).toBe('1920');
  });
});
