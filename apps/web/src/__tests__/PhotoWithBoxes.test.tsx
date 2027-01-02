import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { PhotoWithBoxes } from '../pages/capture/PhotoWithBoxes';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { batteries, bulb, capture, flour } from './captureFixtures';
import { responses } from './propertiesFixtures';

const photo = capture().photos[0]!;

describe('PhotoWithBoxes', () => {
  it('draws each box as a button named by its number and name, and marks the chosen one', () => {
    const chosen: string[] = [];
    render(
      <PlatformHostProvider host={createTestPlatformHost({})}>
        <PhotoWithBoxes photo={photo} proposals={[flour, batteries]} selectedId="p3" onSelect={(id) => chosen.push(id)} alt="Your photo" />
      </PlatformHostProvider>,
    );
    expect(screen.getByRole('button', { name: '3, AA batteries' })).toHaveAttribute('aria-pressed', 'true');
    const first = screen.getByRole('button', { name: '1, Almond flour' });
    expect(first).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(first);
    expect(chosen).toEqual(['p1']);
  });

  it('the list says everything without the picture, and choosing a box marks its row', async () => {
    const noPicture = capture({ photos: [{ ...photo, picture: null }] });
    const host = createTestPlatformHost({ permissions: ['capture:use', 'inventory:write', 'places:read'], responses: { ...responses, 'GET /captures/c1': noPicture } });
    render(
      <PlatformHostProvider host={host}>
        <MemoryRouter initialEntries={['/capture/c1']}>
          <Routes>
            <Route path="/capture/:id" element={<ReviewPage />} />
          </Routes>
        </MemoryRouter>
      </PlatformHostProvider>,
    );
    const list = await screen.findByRole('list', { name: 'What I found' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    // Number, name, count and state, in words.
    expect(rows[1]).toHaveTextContent(/3.*AA batteries.*Count from photo.*count 2.*Check count/);
    expect(rows[2]).toHaveTextContent(new RegExp(`5.*${bulb.name}.*Which bulbs are these.*Needs you`));

    fireEvent.click(screen.getByRole('button', { name: '3, AA batteries' }));
    expect(within(rows[1]!).getAllByRole('button')[0]).toHaveAttribute('aria-expanded', 'true');
  });
});
