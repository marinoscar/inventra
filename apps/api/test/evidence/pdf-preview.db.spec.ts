// Page 1 of a PDF, drawn by the browser: untrusted input on real PostgreSQL.
import sharp from 'sharp';

import { call, detail, get, keep, made, offboard, picture, rowOf, store, storedOf, upload, world, type Evidence } from './harness';
import { data } from '../places/households';

const w = world();

/** An invented PDF, different every time. */
let number = 0;
const pdf = () => keep(w, w.home, Buffer.from(`%PDF-1.7\n% invented manual ${(number += 1)} ${Date.now()}\n`), 'manual', 'application/pdf');
const page = () => picture(1200, 1600, { ground: '#ffffff', thing: '#203040' });
const send = (evidenceId: string, storageObjectId: string, token = w.home) =>
  call(w, token, 'PUT', `/evidence/${evidenceId}/preview`, { storageObjectId });
const code = (res: { body: string }) => (JSON.parse(res.body) as { code: string }).code;

describe('the page of a PDF', () => {
  it('becomes its small versions, stored like any other, and the upload is gone', async () => {
    const kept = await pdf();
    expect(kept).toMatchObject({ previewState: 'none', picture: null });
    const sent = await upload(w, w.home, await page());
    const res = await send(kept.id, sent);
    expect([res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([200, '']);
    const evidence = data<Evidence>(res);
    expect(evidence).toMatchObject({ previewState: 'ready', mimeType: 'application/pdf' });
    // A document: no automatic frame, so that small it shows the top of the page.
    expect(evidence.picture).toMatchObject({ width: 1200, height: 1600, focus: null });
    expect(await rowOf(w, sent)).toBeNull();

    const { previewIds, object } = await storedOf(w, evidence.id);
    expect(previewIds).toHaveLength(3);
    const rows = await Promise.all(previewIds.map(async (id) => (await rowOf(w, id))!));
    for (const row of rows) {
      expect(row).toMatchObject({ orgId: w.households.orgIds[0], uploadedById: null, mimeType: 'image/webp' });
      expect(row.storageKey).toMatch(new RegExp(`^evidence-previews/[0-9a-f-]{36}/${evidence.id}/\\d+\\.webp$`));
    }
    const sizes = await Promise.all(rows.map(async (row) => (await sharp(store.get(row.storageKey)!).metadata()).height));
    expect(sizes.sort((a, b) => a! - b!)).toEqual([320, 960, 1600]);
    expect((await detail(w, w.viewer, evidence.id)).picture!.urls['320']).toContain('/320.webp');

    // Taken once.
    const again = await send(evidence.id, await upload(w, w.home, await page()));
    expect([again.statusCode, code(again)]).toEqual([409, 'EVIDENCE_PREVIEW_NOT_WANTED']);

    expect((await call(w, w.home, 'DELETE', `/evidence/${evidence.id}`)).statusCode).toBe(204);
    expect([...rows.map((row) => row.storageKey), object.storageKey].filter((key) => store.has(key))).toEqual([]);
    expect((await Promise.all(previewIds.map((id) => rowOf(w, id)))).filter(Boolean)).toEqual([]);
  });

  it('is refused when it is not a picture, too large, or not for a PDF', async () => {
    const kept = await pdf();
    const huge = await sharp({ create: { width: 5000, height: 10, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const heavy = Buffer.concat([await page(), Buffer.alloc(5 * 1024 * 1024)]);
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('invented nonsense')]);
    for (const bytes of [Buffer.from('<svg onload="alert(1)"/>'), Buffer.from('%PDF-1.7\n% invented'), broken, huge, heavy]) {
      const res = await send(kept.id, await upload(w, w.home, bytes));
      expect([res.statusCode, code(res)]).toEqual([400, 'EVIDENCE_PREVIEW_INVALID']);
    }
    expect(await detail(w, w.home, kept.id)).toMatchObject({ previewState: 'none', picture: null });
    expect((await storedOf(w, kept.id)).previewIds).toEqual([]);

    const photo = await keep(w, w.home, await picture(800, 600));
    const res = await send(photo.id, await upload(w, w.home, await page()));
    expect([res.statusCode, code(res)]).toEqual([409, 'EVIDENCE_PREVIEW_NOT_WANTED']);
  });

  it('needs the permission, the household and an upload of one’s own', async () => {
    const kept = await pdf();
    const mine = await upload(w, w.home, await page());
    expect((await send(kept.id, mine, w.viewer)).statusCode).toBe(403);
    expect((await send(kept.id, await upload(w, w.other, await page()), w.other)).statusCode).toBe(404);
    expect((await send(kept.id, await upload(w, w.other, await page()))).statusCode).toBe(404);
    // Another evidence's file is nobody's upload.
    const photo = await keep(w, w.home, await picture(900, 700));
    const taken = (await storedOf(w, photo.id)).object.id;
    expect((await send(kept.id, taken)).statusCode).toBe(404);
    expect((await detail(w, w.home, kept.id)).previewState).toBe('none');
    expect((await send(kept.id, mine)).statusCode).toBe(200);
  });

  it('goes with the household', async () => {
    const storageObjectId = await upload(w, w.other, Buffer.from('%PDF-1.7\n% invented other\n'), 'application/pdf');
    const kept = await made<Evidence>(w, w.other, '/evidence', { storageObjectId, kind: 'manual' });
    expect((await send(kept.id, await upload(w, w.other, await page()), w.other)).statusCode).toBe(200);
    const { previewIds } = await storedOf(w, kept.id);
    const keys = (await Promise.all(previewIds.map(async (id) => (await rowOf(w, id))!))).map((row) => row.storageKey);
    const actor = (await get<{ id: string }>(w, w.home, '/auth/me')).id;

    await offboard(w, w.households.orgIds[1], actor);
    expect(keys.filter((key) => store.has(key))).toEqual([]);
    expect((await Promise.all(previewIds.map((id) => rowOf(w, id)))).filter(Boolean)).toEqual([]);
  });
});
