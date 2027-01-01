// HEIC photos on real PostgreSQL, through the real job: small versions, the main
// picture of an item, and the migration that tries the given-up ones again. The
// fixtures are the invented ones of `heic.spec.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Client } from 'pg';
import sharp from 'sharp';

import { call, detail, get, keep, link, product, store, storedOf, system, until, world, type Evidence, type Picture } from './harness';
import { data } from '../places/households';

const w = world();
const heic = (name: string) => readFileSync(join(__dirname, 'fixtures', `${name}.heic`));
const kept = (name: string, bytes = heic(name)) => keep(w, w.home, bytes, 'photo', 'image/heic');
const original = async (id: string) => store.get((await storedOf(w, id)).object.storageKey)!;
const productPicture = async (id: string) => (await get<{ picture: Picture | null }>(w, w.viewer, `/products/${id}`)).picture;

describe('HEIC photos', () => {
  it('get small versions the right way up, and Download gives the original', async () => {
    const evidence = await kept('turned');
    expect(evidence).toMatchObject({ mimeType: 'image/heic', previewState: 'ready', picture: { width: 240, height: 320 } });
    const key = new URL(evidence.picture!.urls['1920']!).pathname.slice(1);
    expect(await sharp(store.get(key)!).metadata()).toMatchObject({ format: 'webp', width: 240, height: 320 });
    expect((await original(evidence.id)).equals(heic('turned'))).toBe(true);
    const { url } = data<{ url: string }>(await call(w, w.home, 'GET', `/evidence/${evidence.id}/url`));
    expect(new URL(url).pathname.slice(1)).toBe((await storedOf(w, evidence.id)).object.storageKey);
  });

  it('lose their location and still get small versions', async () => {
    const evidence = await kept('located');
    expect(evidence.previewState).toBe('ready');
    expect((await original(evidence.id)).includes('INVENTED-DATUM')).toBe(false);
  });

  it('stand for a product, and no longer when their small versions are given up', async () => {
    const productId = await product(w);
    const broken = await kept('broken', heic('plain').subarray(0, 200));
    expect(broken).toMatchObject({ previewState: 'failed', picture: null });
    const first = await link(w, w.home, broken.id, { productId });
    expect(first.isMain).toBe(false);
    const good = await kept('plain');
    expect((await link(w, w.home, good.id, { productId })).isMain).toBe(true);
    expect((await productPicture(productId))!.urls['320']).toContain(`/${good.id}/320.webp`);
    expect((await call(w, w.home, 'PUT', `/inventory/products/${productId}/main-picture`, { evidenceId: broken.id })).statusCode).toBeGreaterThanOrEqual(400);

    const huge = await kept('huge');
    expect(huge).toMatchObject({ previewState: 'failed', picture: null });
    expect((await original(huge.id)).equals(heic('huge'))).toBe(true);
  });

  it('given up before are tried again by the migration, and become the main picture', async () => {
    const productId = await product(w);
    const evidence = await kept('mirrored');
    await link(w, w.home, evidence.id, { productId });
    const brokenBytes = heic('p3').subarray(0, 200);
    const broken = await kept('broken', brokenBytes);
    // As the release before this one left them: failed, no small versions, no main picture.
    await system(w).runAsSystem('migration-tooling', async (tx) => {
      await tx.evidence.updateMany({ where: { id: evidence.id }, data: { previewState: 'failed' } });
      await tx.evidenceLink.updateMany({ where: { evidenceId: evidence.id }, data: { isMain: false } });
    });

    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20270102000000_reprocess_heic_evidence/migration.sql'), 'utf8');
    const { POSTGRES_HOST: host, POSTGRES_PORT: port, POSTGRES_USER: user, POSTGRES_PASSWORD: password, POSTGRES_DB: database } = process.env;
    const client = new Client({ host, port: Number(port ?? 5432), user, password, database });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }

    const done = await until(() => detail(w, w.home, evidence.id), (e: Evidence) => e.previewState === 'ready');
    const main = await until(() => detail(w, w.home, evidence.id), (e) => e.links[0]!.isMain);
    expect(done.picture!.urls['320']).toBeTruthy();
    expect(main.links).toHaveLength(1);
    await until(() => detail(w, w.home, broken.id), (e) => e.previewState === 'failed');
    const jobs = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.job.findMany({ where: { type: 'evidence.preview.render', reason: 'backfill', subjectId: { in: [evidence.id, broken.id] } } }),
    );
    expect(jobs).toHaveLength(2);
  });
});
