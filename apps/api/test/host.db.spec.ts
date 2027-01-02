// The db tier (`npm run test:db`): the whole app, booted against a real,
// migrated and seeded PostgreSQL (POSTGRES_* in the environment), driven
// through HTTP with the non-production test login. Proves the composition:
// identity guards the routes, the seed wrote the permissions,
// and the host core around them (the `{ data }` envelope, request ids,
// maintenance mode, `/api/docs`).
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

import { createApp } from '../src/main';

let app: NestFastifyApplication;
const run = `${Date.now()}`;

async function login(email: string, role: 'admin' | 'contributor' | 'viewer'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email, role } });
  expect(res.statusCode).toBe(302);
  const token = new URL(String(res.headers.location)).searchParams.get('token');
  if (!token) throw new Error(`test login for ${email} returned no token`);
  return token;
}

const as = (token: string) => ({ authorization: `Bearer ${token}` });

/** A success body, unwrapped from the host core's `{ data, meta }` envelope. */
const body = <T,>(res: { json: <U>() => U }): T => res.json<{ data: T }>().data;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app?.close();
});

describe('the host, end to end', () => {
  it('refuses an anonymous caller', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/properties' })).statusCode).toBe(401);
  });

  it('answers 403 to a viewer writing and 400 to an invalid body', async () => {
    const viewer = await login(`vera-${run}@example.test`, 'viewer');
    expect((await app.inject({ method: 'POST', url: '/api/properties', headers: as(viewer), payload: { name: 'x' } })).statusCode).toBe(403);
    const writer = await login(`wes-${run}@example.test`, 'contributor');
    expect((await app.inject({ method: 'POST', url: '/api/properties', headers: as(writer), payload: { name: '' } })).statusCode).toBe(400);
  });

  it('wraps every success in the { data, meta } envelope and echoes the request id (the host core)', async () => {
    const writer = await login(`rid-${run}@example.test`, 'contributor');
    const res = await app.inject({ method: 'GET', url: '/api/properties', headers: { ...as(writer), 'x-request-id': `rid-${run}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ data: expect.any(Object), meta: { timestamp: expect.any(String) } });
    expect(res.headers['x-request-id']).toBe(`rid-${run}`);
  });

  it('holds traffic back during a maintenance window, lets the admin through, and closes it', async () => {
    const admin = await login(`ops-${run}@example.test`, 'admin');
    const writer = await login(`mia-${run}@example.test`, 'contributor');
    const open = await app.inject({ method: 'PUT', url: '/api/admin/maintenance', headers: as(admin), payload: { enabled: true, allowAdmins: true } });
    expect(open.statusCode).toBe(200);
    expect(body<{ enabled: boolean; source: string }>(open)).toMatchObject({ enabled: true, source: 'persisted' });
    try {
      const blocked = await app.inject({ method: 'GET', url: '/api/properties', headers: as(writer) });
      expect(blocked.statusCode).toBe(503);
      expect(blocked.headers['retry-after']).toBe('30');
      expect(blocked.json()).toMatchObject({ details: { reason: 'MAINTENANCE_MODE' } });
      expect((await app.inject({ method: 'GET', url: '/api/properties', headers: as(admin) })).statusCode).toBe(200);
    } finally {
      const closed = await app.inject({ method: 'PUT', url: '/api/admin/maintenance', headers: as(admin), payload: { enabled: false } });
      expect(closed.statusCode).toBe(200);
    }
    expect((await app.inject({ method: 'GET', url: '/api/properties', headers: as(writer) })).statusCode).toBe(200);
  });

  it('serves the API reference and its OpenAPI document', async () => {
    const page = await app.inject({ method: 'GET', url: '/api/docs' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    const document = await app.inject({ method: 'GET', url: '/api/openapi.json' });
    expect(document.statusCode).toBe(200);
    expect(Object.keys(document.json<{ paths: Record<string, unknown> }>().paths)).toEqual(
      expect.arrayContaining(['/api/properties', '/api/admin/maintenance']),
    );
  });
});
