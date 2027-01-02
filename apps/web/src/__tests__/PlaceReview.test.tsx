import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import type { Capture, PlaceSuggestion } from '../pages/capture/api';
import { ReviewPage } from '../pages/capture/ReviewPage';
import { capture, flour } from './captureFixtures';
import { responses } from './propertiesFixtures';

// An invented garage.

const WRITER = ['capture:use', 'inventory:write', 'places:read', 'places:write'];
const garage = { id: 'garage', propertyId: 'h', propertyName: 'Hillside house', path: ['Garage'] };

const suggestion = (over: Partial<PlaceSuggestion> = {}): PlaceSuggestion => ({
  names: [
    { name: 'Workshop', existing: null },
    { name: 'Tool room', existing: null },
  ],
  kind: 'room',
  description: 'Open shelves and a workbench.',
  extraDetails: [{ label: 'Lockable', value: 'yes' }],
  insideOf: null,
  inside: { propertyId: 'h', propertyName: 'Hillside house', parentId: null, path: [] },
  storageSpots: [
    { name: 'Left shelf', kind: 'shelf', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.3 } },
    { name: 'Red cabinet', kind: 'furniture', box: null },
  ],
  ...over,
});

const room = (over: Partial<Capture> = {}) =>
  capture({ purpose: 'place', placeId: null, place: null, proposals: [], placeSuggestion: suggestion(), ...over });

const done = (createdPlace = true) => ({
  accept: { id: 'a1', placeId: 'new', createdPlace, spots: [{ placeId: 's', name: 'Left shelf', created: true }] },
  capture: room({ status: 'done', placeSuggestion: null, placeId: 'new', place: { ...garage, id: 'new', path: ['Workshop'] } }),
});

function Address() {
  const { pathname, search } = useLocation();
  return <div data-testid="address">{pathname + search}</div>;
}

function renderPage(first: Capture, answers: Record<string, unknown> = {}, permissions = WRITER) {
  const host = createTestPlatformHost({ permissions, responses: { ...responses, 'GET /captures/c1': first, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/capture/c1']}>
        <Routes>
          <Route path="/capture/:id" element={<ReviewPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  const sent = (method: string) => host.requests.filter((request) => request.method === method);
  return { host, sent };
}

const name = () => screen.findByRole('textbox', { name: /^Name/ });
const press = (label: string | RegExp) => fireEvent.click(screen.getByRole('button', { name: label }));
// The places must have loaded before "Inside" is known.
const ready = async (label: string) => waitFor(() => expect(screen.getByRole('button', { name: label })).toBeEnabled());

describe('PlaceReview', () => {
  it('saves the suggested place and the ticked spots with one tap, then offers to photograph it', async () => {
    const { sent } = renderPage(room(), { 'POST /captures/c1/accept-place': done() });

    expect(await name()).toHaveValue('Workshop');
    expect(screen.getByRole('heading', { level: 1, name: 'New place' })).toBeInTheDocument();
    expect(screen.getByText('Open shelves and a workbench.')).toBeInTheDocument();
    await ready('Save workshop and 2 more');
    expect(sent('POST')).toHaveLength(0);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Also add Red cabinet' }));
    press('Save workshop and 1 more');

    expect(await screen.findByRole('heading', { level: 1, name: 'Workshop is saved' })).toBeInTheDocument();
    const [post] = sent('POST');
    expect(post!.body).toEqual({
      propertyId: 'h',
      parentId: null,
      name: 'Workshop',
      kind: 'room',
      description: 'Open shelves and a workbench.',
      extraDetails: [{ label: 'Lockable', value: 'yes' }],
      spots: [{ name: 'Left shelf', kind: 'shelf' }],
    });
    expect(post!.headers?.['Idempotency-Key']).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Photograph what is in it' })).toHaveAttribute('href', '/capture?place=new');
  });

  it('puts another suggested name one tap away, and lets the description and details be corrected', async () => {
    const { sent } = renderPage(room(), { 'POST /captures/c1/accept-place': done() });
    await name();
    press('Tool room');
    expect(await name()).toHaveValue('Tool room');
    press('Edit description and details');
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Damp corner.' } });
    press('Remove detail 1');
    await ready('Save tool room and 2 more');
    press('Save tool room and 2 more');
    await waitFor(() => expect(sent('POST')[0]?.body).toMatchObject({ name: 'Tool room', description: 'Damp corner.', extraDetails: [] }));
  });

  it('asks before making a second place of that name, and adds the photo to it', async () => {
    const { sent } = renderPage(room(), {
      'POST /captures/c1/accept-place': (request: { body: { existingPlaceId?: string } }) => {
        if (!request.body.existingPlaceId) {
          throw createTestApiError(409, 'You have a Garage.', 'CAPTURE_PLACE_EXISTS', {
            placeId: 'garage',
            propertyName: 'Hillside house',
            path: ['Garage'],
          });
        }
        return done(false);
      },
    });
    fireEvent.change(await name(), { target: { value: 'Garage' } });
    await ready('Save garage and 2 more');
    press('Save garage and 2 more');

    expect(await screen.findByText('You have a Garage. Add this photo to it?')).toBeInTheDocument();
    // Directly under the same place, a second one cannot be made.
    expect(screen.queryByRole('button', { name: 'Create another here' })).not.toBeInTheDocument();
    press('Add to Garage');
    expect(await screen.findByRole('heading', { level: 1, name: /Photo added to/ })).toBeInTheDocument();
    expect(sent('POST')[1]!.body).toEqual({
      existingPlaceId: 'garage',
      spots: [
        { name: 'Left shelf', kind: 'shelf' },
        { name: 'Red cabinet', kind: 'furniture' },
      ],
    });
  });

  it('says so before saving when the suggested name is already there', async () => {
    renderPage(room({ placeSuggestion: suggestion({ names: [{ name: 'Garage', existing: garage }] }) }));
    expect(await screen.findByText('You have a Garage. Add this photo to it?')).toBeInTheDocument();
  });

  it('keeps the photo with AI off and takes a typed name', async () => {
    const failed = room({ status: 'failed', failureCode: 'AI_DISABLED', placeSuggestion: null, place: garage, placeId: 'garage' });
    const { sent } = renderPage(failed, { 'POST /captures/c1/accept-place': done() });

    expect(await screen.findByText('AI is off. Your photo is kept. Type the name.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save place' })).toBeDisabled();
    fireEvent.change(await name(), { target: { value: 'Back shelf' } });
    await ready('Save back shelf');
    press('Save back shelf');
    await waitFor(() => expect(sent('POST')[0]?.body).toMatchObject({ propertyId: 'h', parentId: 'garage', name: 'Back shelf', kind: 'room', spots: [] }));
  });

  it('can be turned into things after all', async () => {
    const { sent } = renderPage(room({ placeSuggestion: null }), { 'PATCH /captures/c1': capture() });
    expect(await screen.findByText('No place was recognised in this photo. Type the name.')).toBeInTheDocument();
    press('Not a place? Find the things in it');
    expect(await screen.findByRole('list', { name: 'What I found' })).toBeInTheDocument();
    expect(sent('PATCH')[0]!.body).toEqual({ purpose: 'items' });
  });

  it('offers to record photos of things as a place', async () => {
    const { sent } = renderPage(capture({ suggestedPurpose: 'place', proposals: [flour] }), { 'PATCH /captures/c1': room() });
    await screen.findByText('This looks like a room or a piece of storage.');
    press('Record this as a place');
    await screen.findByRole('heading', { level: 1, name: 'New place' });
    expect(await name()).toHaveValue('Workshop');
    expect(sent('PATCH')[0]!.body).toEqual({ purpose: 'place' });
  });

  it('numbers the spots on the photo', async () => {
    renderPage(room());
    expect(await screen.findByRole('button', { name: '1, Left shelf' })).toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'Also add what is in it' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(2);
  });
});
