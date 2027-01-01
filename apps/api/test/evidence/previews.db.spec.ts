// Small versions on real PostgreSQL: every shape of photo, what is read from
// it, and that the files go when the picture or the household goes.
import { buildObjectKey } from '@marinoscar/platform-api/storage';
import sharp from 'sharp';

import { call, detail, get, keep, offboard, picture, rowOf, store, storedOf, world, type Evidence } from './harness';
import { data } from '../places/households';

const w = world();

/** The stored small version behind one size. */
async function version(evidence: Evidence, size: '320' | '960' | '1920') {
  const url = evidence.picture!.urls[size]!;
  expect(url).toContain('expires=300');
  const key = new URL(url).pathname.slice(1);
  expect(key).toMatch(new RegExp(`^evidence-previews/[0-9a-f-]{36}/${evidence.id}/\\d+\\.webp$`));
  const meta = await sharp(store.get(key)!).metadata();
  return { key, format: meta.format, width: meta.width, height: meta.height, exif: meta.exif };
}

describe('small versions', () => {
  it.each([
    ['a tall photo', 900, 2400, [120, 320], [360, 960], [720, 1920]],
    ['a wide photo', 2400, 800, [320, 107], [960, 320], [1920, 640]],
  ])('of %s keep its shape', async (_name, width, height, small, medium, large) => {
    const bytes = await picture(width, height);
    const evidence = await keep(w, w.home, bytes);
    expect(evidence).toMatchObject({ previewState: 'ready', picture: { width, height, backdrop: 'photo' } });
    expect(evidence.picture!.color).toMatch(/^#[0-9a-f]{6}$/);
    for (const [size, [x, y]] of [['320', small], ['960', medium], ['1920', large]] as const) {
      expect(await version(evidence, size)).toMatchObject({ format: 'webp', width: x, height: y, exif: undefined });
    }
    // The original is exactly what was sent.
    expect(store.get((await storedOf(w, evidence.id)).object.storageKey)!.equals(bytes)).toBe(true);
  });

  it('turn a sideways photo the right way up', async () => {
    const bytes = await sharp(await picture(1200, 800)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const evidence = await keep(w, w.home, bytes);
    expect(evidence.picture).toMatchObject({ width: 800, height: 1200 });
    expect(await version(evidence, '320')).toMatchObject({ width: 213, height: 320 });
    expect(await version(evidence, '1920')).toMatchObject({ width: 800, height: 1200 });
  });

  it('never enlarge a small photo: one file serves every size it cannot fill', async () => {
    const tiny = await keep(w, w.home, await picture(200, 150));
    expect(await version(tiny, '320')).toMatchObject({ width: 200, height: 150 });
    expect((await storedOf(w, tiny.id)).previewIds).toHaveLength(1);
    expect(tiny.picture!.urls['960']).toBe(tiny.picture!.urls['320']);

    const mid = await keep(w, w.home, await picture(640, 480));
    expect(await version(mid, '960')).toMatchObject({ width: 640, height: 480 });
    expect(mid.picture!.urls['1920']).toBe(mid.picture!.urls['960']);
    expect((await storedOf(w, mid.id)).previewIds).toHaveLength(2);
  });

  it('say when the backdrop is white, and frame where the thing is', async () => {
    const evidence = await keep(w, w.home, await picture(800, 800, { ground: '#ffffff', thing: '#203040' }));
    expect(evidence.picture!.backdrop).toBe('white');
    expect(evidence.picture!.focus).toMatchObject({ w: 0.6, h: 0.6 });
    expect((await storedOf(w, evidence.id)).focusSource).toBe('auto');
  });

  it('are given up for a broken file, JPEG or HEIC, which is kept and can be downloaded', async () => {
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('invented nonsense, not a picture')]);
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic\0\0\0\0mif1heic invented')]);
    for (const [bytes, type] of [[broken, 'image/jpeg'], [heic, 'image/heic']] as const) {
      const evidence = await keep(w, w.home, bytes, 'photo', type);
      expect(evidence).toMatchObject({ previewState: 'failed', mimeType: type });
      expect(evidence.picture?.urls['320'] ?? null).toBeNull();
      expect(data<{ url: string }>(await call(w, w.home, 'GET', `/evidence/${evidence.id}/url`)).url).toContain('expires=300');
      expect(store.get((await storedOf(w, evidence.id)).object.storageKey)!.equals(bytes)).toBe(true);
    }
  });

  it('are not made for a PDF', async () => {
    const evidence = await keep(w, w.home, Buffer.from('%PDF-1.7\n% invented manual\n'), 'manual', 'application/pdf');
    expect(evidence).toMatchObject({ previewState: 'none', picture: null });
  });

  it('are deleted with the original, bytes and rows', async () => {
    const evidence = await keep(w, w.home, await picture(2000, 1000));
    const { previewIds, object } = await storedOf(w, evidence.id);
    expect(previewIds).toHaveLength(3);
    const rows = await Promise.all(previewIds.map(async (id) => (await rowOf(w, id))!));
    for (const row of rows) expect(row).toMatchObject({ orgId: w.households.orgIds[0], uploadedById: null });
    const keys = rows.map((row) => row.storageKey);
    expect(keys.every((key) => store.has(key))).toBe(true);
    // Nobody's upload: the platform's owner-only routes refuse them.
    expect((await call(w, w.home, 'GET', `/storage/objects/${previewIds[0]}`)).statusCode).toBeGreaterThanOrEqual(403);

    expect((await call(w, w.home, 'DELETE', `/evidence/${evidence.id}`)).statusCode).toBe(204);
    expect(keys.filter((key) => store.has(key))).toEqual([]);
    expect(store.has(object.storageKey)).toBe(false);
    expect((await Promise.all(previewIds.map((id) => rowOf(w, id)))).filter(Boolean)).toEqual([]);
  });

  it('are listed with their links in one answer', async () => {
    const listed = await get<{ items: Evidence[] }>(w, w.viewer, '/evidence?pageSize=100');
    const ready = listed.items.filter((item) => item.previewState === 'ready');
    expect(ready.length).toBeGreaterThan(2);
    for (const item of ready) expect(item.picture!.urls['320']).toContain(`/${item.id}/320.webp`);
    expect((await detail(w, w.viewer, ready[0]!.id)).picture!.urls['320']).toBe(ready[0]!.picture!.urls['320']);
  });

  it('go with the household', async () => {
    const evidence = await keep(w, w.other, await picture(1000, 700));
    const { previewIds } = await storedOf(w, evidence.id);
    const prefix = buildObjectKey('evidence-previews', { orgId: w.households.orgIds[1] }, evidence.id, 'x').slice(0, -1);
    expect([...store.keys()].filter((key) => key.startsWith(prefix))).toHaveLength(previewIds.length);
    const actor = (await get<{ id: string }>(w, w.home, '/auth/me')).id;

    await offboard(w, w.households.orgIds[1], actor);
    expect([...store.keys()].filter((key) => key.startsWith(prefix))).toEqual([]);
    expect((await Promise.all(previewIds.map((id) => rowOf(w, id)))).filter(Boolean)).toEqual([]);
  });
});
