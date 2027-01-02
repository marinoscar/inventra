// A place from a photo on real PostgreSQL, as an ordinary role, with two
// households. The jobs are replaced here and their results handed to
// `CaptureResults`, as they do. Every record is invented.
import { randomUUID } from 'node:crypto';

import { acceptPlaceViewSchema, captureViewSchema } from '../../src/domain/capture/capture.schemas';
import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import type { PlaceResult } from '../../src/domain/capture/place.map';
import { CapturePlaceHandler } from '../../src/domain/capture/place.job';
import { call, get, keep, made, picture, system, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();

let jobs: jest.SpyInstance[];
let photo: Evidence;

interface Place {
  id: string;
  parentId: string | null;
  name: string;
  kind: string;
  description: string | null;
  extraDetails: Array<{ label: string; value: string }>;
  picture?: { evidenceId: string } | null;
}
interface Capture {
  id: string;
  purpose: string;
  suggestedPurpose: string | null;
  status: string;
  placeId: string | null;
  placeSuggestion: { names: Array<{ name: string; existing: { id: string } | null }>; inside: { propertyId: string } | null } | null;
  proposals: Array<{ id: string }>;
  accepts: Array<{ id: string; placeId: string | null }>;
}
interface Accepted {
  accept: { id: string; placeId: string; createdPlace: boolean; spots: Array<{ placeId: string; name: string; created: boolean }> };
  capture: Capture;
}

const found: PlaceResult = {
  names: ['Garage', 'Workshop'],
  kind: 'room',
  description: 'Open shelves and a workbench.',
  extraDetails: [{ label: 'Lockable', value: 'yes' }],
  insideOf: 'Invented house',
  storageSpots: [{ name: 'Left shelf', kind: 'shelf', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.5 } }],
};

beforeAll(async () => {
  jobs = [CaptureIdentifyHandler, CapturePlaceHandler].map((handler) => hold(handler));
  photo = await keep(w, w.home, await picture(800, 600));
});
afterAll(() => jobs.forEach((job) => job.mockRestore()));

const results = () => w.app.get(CaptureResults, { strict: false });
const org = () => w.households.orgIds[0];
const newProperty = async (token = w.home) =>
  (await made(w, token, '/properties', { name: `Invented house ${randomUUID().slice(0, 8)}`, kind: 'home' })).id;
const newPlace = (propertyId: string, name: string, parentId: string | null = null) =>
  made<Place>(w, w.home, '/places', { propertyId, parentId, name, kind: 'room' });
const start = (body: object = {}) => made<Capture>(w, w.home, '/captures', { evidenceIds: [photo.id], purpose: 'place', ...body });
const read = (id: string) => get<Capture>(w, w.home, `/captures/${id}`);
const tree = async (propertyId: string) =>
  data<Place[]>(await call(w, w.home, 'GET', `/properties/${propertyId}/places`));

async function seen(body: object = {}): Promise<Capture> {
  const capture = await start(body);
  expect(await results().place(org(), capture.id, found)).toBe(true);
  return read(capture.id);
}

const save = (captureId: string, payload: object, key: string | null = randomUUID(), token = w.home) =>
  w.app.inject({
    method: 'POST',
    url: `/api/captures/${captureId}/accept-place`,
    headers: { authorization: `Bearer ${token}`, ...(key ? { 'idempotency-key': key } : {}) },
    payload,
  });
const newGarage = (propertyId: string, more: object = {}) => ({
  propertyId,
  name: 'Garage',
  kind: 'room',
  spots: [{ name: 'Left shelf', kind: 'shelf' }],
  ...more,
});

describe('saving a place from a photo', () => {
  it('creates nothing until it is accepted, then the place, its spots and its photo', async () => {
    const propertyId = await newProperty();
    const capture = await seen();
    captureViewSchema.parse(capture);
    expect(capture).toMatchObject({ purpose: 'place', status: 'ready', suggestedPurpose: 'place' });
    expect(capture.placeSuggestion!.names.map((each) => each.name)).toEqual(['Garage', 'Workshop']);
    expect(await tree(propertyId)).toEqual([]);

    const key = randomUUID();
    const body = newGarage(propertyId, { description: found.description, extraDetails: found.extraDetails });
    const res = await save(capture.id, body, key);
    expect(res.statusCode).toBe(201);
    const saved = data<Accepted>(res);
    acceptPlaceViewSchema.parse(saved);
    expect(saved.accept).toMatchObject({ createdPlace: true, spots: [{ name: 'Left shelf', created: true }] });
    expect(saved.capture).toMatchObject({ status: 'done', placeId: saved.accept.placeId, accepts: [{ placeId: saved.accept.placeId }] });

    const places = await tree(propertyId);
    expect(places.map((place) => [place.name, place.parentId])).toEqual([
      ['Garage', null],
      ['Left shelf', saved.accept.placeId],
    ]);
    const garage = await get<Place>(w, w.home, `/places/${saved.accept.placeId}`);
    expect(garage).toMatchObject({ description: found.description, extraDetails: found.extraDetails, picture: { evidenceId: photo.id } });

    // The same key answers the same; another body with it is refused; a saved capture is done.
    expect(data<Accepted>(await save(capture.id, body, key)).accept).toEqual(saved.accept);
    expect((await save(capture.id, { ...body, name: 'Shed' }, key)).json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect((await save(capture.id, { ...body, name: 'Shed' })).json()).toMatchObject({ code: 'CAPTURE_STATE' });
    expect((await save(capture.id, body, null)).statusCode).toBe(400);
    const undo = await call(w, w.home, 'POST', `/captures/${capture.id}/accepts/${saved.accept.id}/undo`);
    expect(undo.json()).toMatchObject({ code: 'CAPTURE_STATE' });
    expect(await tree(propertyId)).toHaveLength(2);
  });

  it('creates the place and spots together or neither', async () => {
    const propertyId = await newProperty();
    let parentId: string | null = null;
    for (let depth = 1; depth <= 7; depth += 1) parentId = (await newPlace(propertyId, `Level ${depth}`, parentId)).id;
    const capture = await seen();
    // The place would be the eighth level, its spot the ninth.
    const res = await save(capture.id, newGarage(propertyId, { parentId }));
    expect(res.json()).toMatchObject({ code: 'PLACE_TOO_DEEP' });
    expect(await tree(propertyId)).toHaveLength(7);
    expect(await read(capture.id)).toMatchObject({ status: 'ready', accepts: [] });
  });

  it('offers the place that already has the name, and adds the photo to it', async () => {
    const propertyId = await newProperty();
    const garage = await newPlace(propertyId, 'garage');
    const bench = await newPlace(propertyId, 'Workbench', garage.id);
    const capture = await seen({ placeId: null });

    const refused = await save(capture.id, newGarage(propertyId));
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: 'CAPTURE_PLACE_EXISTS',
      message: 'You have a garage. Add this photo to it?',
      details: { placeId: garage.id, path: ['garage'] },
    });
    expect(await tree(propertyId)).toHaveLength(2);

    const res = await save(capture.id, {
      existingPlaceId: garage.id,
      spots: [
        { name: 'workbench', kind: 'furniture' },
        { name: 'Left shelf', kind: 'shelf' },
      ],
    });
    expect(res.statusCode).toBe(201);
    expect(data<Accepted>(res).accept).toMatchObject({
      placeId: garage.id,
      createdPlace: false,
      spots: [{ placeId: bench.id, name: 'Workbench', created: false }, { name: 'Left shelf', created: true }],
    });
    expect(await tree(propertyId)).toHaveLength(3);
    expect(await get<Place>(w, w.home, `/places/${garage.id}`)).toMatchObject({ picture: { evidenceId: photo.id } });
  });

  it('allows the same name elsewhere when asked to, never beside it', async () => {
    const propertyId = await newProperty();
    const house = await newPlace(propertyId, 'Annex');
    await newPlace(propertyId, 'Garage');
    const capture = await seen();
    const beside = await save(capture.id, newGarage(propertyId, { createAnyway: true }));
    expect(beside.json()).toMatchObject({ code: 'PLACE_NAME_TAKEN' });
    const inside = await save(capture.id, newGarage(propertyId, { parentId: house.id, createAnyway: true }));
    expect(inside.statusCode).toBe(201);
  });

  it('saves a typed name when AI could not look', async () => {
    const propertyId = await newProperty();
    const capture = await start();
    await results().fail(org(), capture.id, 'AI_DISABLED');
    const res = await save(capture.id, { propertyId, name: 'Attic', kind: 'room' });
    expect(res.statusCode).toBe(201);
    expect(data<Accepted>(res).capture).toMatchObject({ status: 'done', failureCode: null, placeSuggestion: null });
  });

  it('lets only a person change what the photos are for', async () => {
    const propertyId = await newProperty();
    const capture = await made<Capture>(w, w.home, '/captures', { evidenceIds: [photo.id] });
    expect(capture).toMatchObject({ purpose: 'items' });
    const early = await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'place' });
    expect(early.json()).toMatchObject({ code: 'CAPTURE_STATE' });
    expect((await save(capture.id, newGarage(propertyId))).json()).toMatchObject({ code: 'CAPTURE_STATE' });

    await results().ready(org(), capture.id, [{ name: 'Invented jar' }], {}, 'place');
    expect(await read(capture.id)).toMatchObject({ purpose: 'items', suggestedPurpose: 'place' });
    const changed = data<Capture>(await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'place' }));
    expect(changed).toMatchObject({ purpose: 'place', status: 'processing' });
    await results().place(org(), capture.id, found);
    // What was already found is shown again without asking the model.
    const back = data<Capture>(await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'items' }));
    expect(back).toMatchObject({ purpose: 'items', status: 'ready', proposals: [expect.anything()] });
    const queued = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.job.findMany({ where: { subjectId: capture.id }, select: { type: true } }),
    );
    expect(queued.map((job) => job.type)).toContain('capture.place');
  });

  it('keeps households apart', async () => {
    const propertyId = await newProperty();
    const theirs = await newProperty(w.households.other);
    const garage = await newPlace(propertyId, 'Garage');
    const capture = await seen();
    expect((await save(capture.id, newGarage(theirs), randomUUID(), w.households.other)).statusCode).toBe(404);
    expect((await save(capture.id, newGarage(theirs))).statusCode).toBe(404);
    expect((await save(capture.id, { existingPlaceId: randomUUID() })).statusCode).toBe(404);
    expect((await save(capture.id, { existingPlaceId: garage.id }, randomUUID(), w.households.viewer)).statusCode).toBe(403);
    expect(data<Place[]>(await call(w, w.households.other, 'GET', `/properties/${theirs}/places`))).toEqual([]);
    expect(await read(capture.id)).toMatchObject({ status: 'ready', accepts: [] });
  });
});

describe('a place described by hand', () => {
  it('takes a description and extra details on the place routes', async () => {
    const propertyId = await newProperty();
    const attic = await made<Place>(w, w.home, '/places', {
      propertyId,
      name: 'Attic',
      kind: 'room',
      description: 'Under the roof',
      extraDetails: [{ label: 'Damp', value: 'in winter' }],
    });
    expect(attic).toMatchObject({ description: 'Under the roof', extraDetails: [{ label: 'Damp', value: 'in winter' }] });
    const edited = await call(w, w.home, 'PATCH', `/places/${attic.id}`, { description: null, extraDetails: [] });
    expect(data<Place>(edited)).toMatchObject({ description: null, extraDetails: [] });
    const long = await call(w, w.home, 'PATCH', `/places/${attic.id}`, { description: 'x'.repeat(501) });
    expect(long.statusCode).toBe(400);
  });
});

describe('the parent of a place after "record this as a place"', () => {
  const become = async (id: string, purpose: 'items' | 'place') =>
    data<Capture>(await call(w, w.home, 'PATCH', `/captures/${id}`, { purpose }));

  it('is not where the things were going, which may be the photographed place', async () => {
    const garage = await newPlace(await newProperty(), 'Garage');
    const capture = await made<Capture>(w, w.home, '/captures', { evidenceIds: [photo.id], placeId: garage.id });
    await results().ready(org(), capture.id, [{ name: 'Invented jar' }], {}, 'place');
    expect(await become(capture.id, 'place')).toMatchObject({ purpose: 'place', placeId: null });
  });

  it('is kept by a capture that was already read as a place', async () => {
    const garage = await newPlace(await newProperty(), 'Garage');
    const capture = await seen({ placeId: garage.id });
    await become(capture.id, 'items');
    await results().ready(org(), capture.id, [{ name: 'Invented jar' }]);
    expect(await become(capture.id, 'place')).toMatchObject({ placeId: garage.id });
  });
});
