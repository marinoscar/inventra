// The main picture and framing, on real PostgreSQL: which photo stands for a
// record, who may choose it, and that a person's frame is never replaced.
import { randomUUID } from 'node:crypto';

import { call, detail, get, keep, link, made, picture, place, product, property, store, storedOf, system, until, world, type Evidence, type Picture } from './harness';
import { data, type Method } from '../places/households';

const w = world();

const photo = async (token = w.home) => keep(w, token, await picture(640, 480));
const choose = (token: string, kind: 'products' | 'assets' | 'places', id: string, evidenceId: string) =>
  call(w, token, 'PUT' as Method, `/inventory/${kind}/${id}/main-picture`, { evidenceId });
const mains = async (key: 'productId' | 'assetId' | 'placeId', id: string) =>
  (await get<{ items: Evidence[] }>(w, w.home, `/evidence?${key}=${id}&pageSize=100`)).items
    .filter((item) => item.links.some((l) => l[key] === id && l.isMain))
    .map((item) => item.id);

interface Pictured {
  picture: Picture | null;
}
const productOf = (id: string) => get<Pictured & { assets: Array<Pictured & { id: string }> }>(w, w.viewer, `/products/${id}`);
const assetOf = (id: string) => get<Pictured>(w, w.viewer, `/assets/${id}`);
const rowsOf = async (productId: string) =>
  (await get<{ items: Array<Pictured & { productId: string; assetId: string | null }> }>(w, w.viewer, '/inventory?pageSize=100')).items.filter(
    (row) => row.productId === productId,
  );

describe('the main picture', () => {
  it('is the first photo, not a later one, until a person chooses, and the oldest left when it goes', async () => {
    const productId = await product(w);
    expect((await productOf(productId)).picture).toBeNull();
    const [first, second, third] = [await photo(), await photo(), await photo()];
    const firstLink = await link(w, w.home, first.id, { productId });
    await link(w, w.home, second.id, { productId });
    await link(w, w.home, third.id, { productId });
    expect(await mains('productId', productId)).toEqual([first.id]);
    expect((await productOf(productId)).picture).toMatchObject({ evidenceId: first.id, width: 640, height: 480 });

    expect((await choose(w.home, 'products', productId, third.id)).statusCode).toBe(204);
    expect((await choose(w.home, 'products', productId, third.id)).statusCode).toBe(204);
    expect(await mains('productId', productId)).toEqual([third.id]);
    expect((await rowsOf(productId))[0]!.picture!.urls['320']).toContain(`/${third.id}/320.webp`);

    expect((await call(w, w.home, 'DELETE', `/evidence/${third.id}?confirm=true`)).statusCode).toBe(204);
    expect(await mains('productId', productId)).toEqual([first.id]);
    expect((await call(w, w.home, 'DELETE', `/evidence/links/${firstLink.id}`)).statusCode).toBe(204);
    expect(await mains('productId', productId)).toEqual([second.id]);
    expect((await call(w, w.home, 'DELETE', `/evidence/${second.id}?confirm=true`)).statusCode).toBe(204);
    expect(await mains('productId', productId)).toEqual([]);
    expect((await productOf(productId)).picture).toBeNull();
  });

  it("belongs to an asset, which without one shows its product's, and to a place", async () => {
    const productId = await product(w);
    const propertyId = await property(w);
    const placeId = await place(w, propertyId);
    const { assetId } = await made<{ assetId: string }>(w, w.home, '/inventory/items', { kind: 'asset', productId, placeId });
    const ofProduct = await photo();
    await link(w, w.home, ofProduct.id, { productId });
    for (const shown of [await assetOf(assetId), (await productOf(productId)).assets[0]!, (await rowsOf(productId)).find((r) => r.assetId === assetId)!]) {
      expect(shown.picture!.evidenceId).toBe(ofProduct.id);
    }

    const ofAsset = await photo();
    const other = await photo();
    await link(w, w.home, ofAsset.id, { assetId });
    await link(w, w.home, other.id, { assetId });
    expect((await assetOf(assetId)).picture!.evidenceId).toBe(ofAsset.id);
    expect((await productOf(productId)).picture!.evidenceId).toBe(ofProduct.id);
    expect((await choose(w.home, 'assets', assetId, other.id)).statusCode).toBe(204);
    expect((await assetOf(assetId)).picture!.evidenceId).toBe(other.id);

    const tree = () => get<Array<Pictured & { id: string }>>(w, w.viewer, `/properties/${propertyId}/places`);
    expect((await tree())[0]!.picture).toBeNull();
    const shelf = await photo();
    await link(w, w.home, ofAsset.id, { placeId });
    await link(w, w.home, shelf.id, { placeId });
    expect((await choose(w.home, 'places', placeId, shelf.id)).statusCode).toBe(204);
    expect((await tree())[0]!.picture!.evidenceId).toBe(shelf.id);
    expect((await get<Pictured>(w, w.viewer, `/places/${placeId}`)).picture!.evidenceId).toBe(shelf.id);
    const received = await w.app.inject({
      method: 'POST',
      url: '/api/movements/receive',
      headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
      payload: { productId, quantity: 2, placeId },
    });
    const lotId = data<{ lots: Array<{ id: string }> }>(received).lots[0]!.id;
    expect((await get<Pictured>(w, w.viewer, `/lots/${lotId}`)).picture!.evidenceId).toBe(ofProduct.id);
  });

  it("is never a document, an unlinked photo or another household's", async () => {
    const productId = await product(w);
    const first = await photo();
    await link(w, w.home, first.id, { productId });
    const manual = await keep(w, w.home, Buffer.from('%PDF-1.7\n% invented manual\n'), 'manual', 'application/pdf');
    const invoicePhoto = await keep(w, w.home, await picture(300, 500), 'invoice');
    await link(w, w.home, manual.id, { productId });
    await link(w, w.home, invoicePhoto.id, { productId });
    for (const document of [manual, invoicePhoto]) {
      const res = await choose(w.home, 'products', productId, document.id);
      expect([res.statusCode, (res.json() as { code: string }).code]).toEqual([400, 'EVIDENCE_NOT_A_PHOTO']);
    }
    const unlinked = await photo();
    expect((await choose(w.home, 'products', productId, unlinked.id)).statusCode).toBe(404);

    const theirs = await photo(w.other);
    expect((await choose(w.home, 'products', productId, theirs.id)).statusCode).toBe(404);
    expect((await choose(w.other, 'products', productId, theirs.id)).statusCode).toBe(404);
    expect((await choose(w.viewer, 'products', productId, first.id)).statusCode).toBe(403);
    expect((await call(w, w.home, 'PUT' as Method, `/inventory/products/${productId}/main-picture`, {})).statusCode).toBe(400);
    expect(await mains('productId', productId)).toEqual([first.id]);
  });

  it('is one, when two people choose at once', async () => {
    const productId = await product(w);
    const photos = [await photo(), await photo(), await photo()];
    for (const each of photos) await link(w, w.home, each.id, { productId });
    const answers = await Promise.all([...photos, ...photos].map((each) => choose(w.home, 'products', productId, each.id)));
    expect(answers.map((a) => a.statusCode)).toEqual(Array(6).fill(204));
    expect(await mains('productId', productId)).toHaveLength(1);
  });
});

describe('framing', () => {
  const frame = { x: 0.1, y: 0.2, w: 0.3, h: 0.25 };
  const patch = (token: string, id: string, focus: object | null) => call(w, token, 'PATCH', `/evidence/${id}/focus`, { focus });

  it('set by a person survives the automatic one, and can be given back', async () => {
    const evidence = await photo();
    const auto = evidence.picture!.focus!;
    const set = await patch(w.home, evidence.id, frame);
    expect(data<Evidence>(set).picture!.focus).toEqual(frame);

    // The preview job again, and the same file uploaded again: neither touches it.
    const orgId = w.households.orgIds[0];
    const job = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.job.create({
        data: { type: 'evidence.preview.render', reason: 'rerun', orgId, payload: { evidenceId: evidence.id, orgId } },
      }),
    );
    await until(
      () => system(w).runAsSystem('migration-tooling', (tx) => tx.job.findUnique({ where: { id: job.id } })),
      (row) => row?.status === 'succeeded',
    );
    const stored = await storedOf(w, evidence.id);
    const duplicate = await keep(w, w.home, store.get(stored.object.storageKey)!);
    expect(duplicate).toMatchObject({ id: evidence.id, duplicate: true });
    expect((await detail(w, w.home, evidence.id)).picture!.focus).toEqual(frame);
    expect((await storedOf(w, evidence.id)).focusSource).toBe('person');

    expect(data<Evidence>(await patch(w.home, evidence.id, null)).picture!.focus).toEqual(auto);
    expect((await storedOf(w, evidence.id)).focusSource).toBe('auto');
  });

  it('refuses a frame outside the picture, a document, a viewer and another household', async () => {
    const evidence = await photo();
    expect((await patch(w.home, evidence.id, { x: 0.8, y: 0, w: 0.5, h: 0.5 })).statusCode).toBe(400);
    expect((await call(w, w.home, 'PATCH', `/evidence/${evidence.id}/focus`, {})).statusCode).toBe(400);
    expect((await patch(w.viewer, evidence.id, frame)).statusCode).toBe(403);
    expect((await patch(w.other, evidence.id, frame)).statusCode).toBe(404);
    const manual = await keep(w, w.home, Buffer.from('%PDF-1.7\n% invented warranty\n'), 'warranty', 'application/pdf');
    expect((await patch(w.home, manual.id, frame)).statusCode).toBe(400);
  });
});
