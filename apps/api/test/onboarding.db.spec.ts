// The household's first steps on real PostgreSQL (issue #50): each turns done
// by the real action, they change with AI off, and a second member sees only
// what is new to them. No sample data: the household starts empty.
import { randomUUID } from 'node:crypto';

import { AiConfigService, AiService } from '@marinoscar/platform-api/ai';
import { StorageConfigService } from '@marinoscar/platform-api/storage';

import { CaptureResults } from '../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../src/domain/capture/identify.job';
import { says, scripted } from './ask/script';
import { hold } from './capture/hold';
import { call, get, keep, made, picture, system, world } from './evidence/harness';

const w = world();
let second: string;
let home: string;
let shelf: string;

interface Step {
  id: string;
  status: string;
  detail: string | null;
}

const steps = async (token: string) => (await get<{ user: { steps: Step[] } }>(w, token, '/onboarding')).user.steps;
const states = async (token: string) => (await steps(token)).map((step) => `${step.id}:${step.status}`);

beforeAll(async () => {
  const email = `second-${Date.now()}@example.test`;
  await system(w).runAsSystem('migration-tooling', async (tx) => {
    const role = await tx.role.findUniqueOrThrow({ where: { name: 'contributor' } });
    const user = await tx.user.create({ data: { email, userSettings: { create: { value: {} } } } });
    await tx.membership.create({ data: { orgId: w.households.orgIds[0], userId: user.id, roleId: role.id } });
  });
  const res = await w.app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email, role: 'contributor' } });
  second = new URL(String(res.headers.location)).searchParams.get('token') as string;
});

describe('the first steps, with AI off', () => {
  it('are all still to do in an empty household', async () => {
    expect(await states(w.home)).toEqual(['home.property:todo', 'home.place:todo', 'home.item:todo', 'home.search:todo']);
  });

  it('tick as the real things are done', async () => {
    home = (await made(w, w.home, '/properties', { name: 'Hillside house', kind: 'home' })).id;
    expect(await states(w.home)).toContain('home.property:done');
    shelf = (await made(w, w.home, '/places', { propertyId: home, name: 'Pantry', kind: 'room' })).id;
    expect(await states(w.home)).toContain('home.place:done');
    await made(w, w.home, '/inventory/items', { kind: 'asset', name: 'Stock pot', placeId: shelf });
    expect(await states(w.home)).toContain('home.item:done');
    await get(w, w.home, '/search?q=pot');
    expect((await states(w.home)).every((state) => state.endsWith(':done'))).toBe(true);
  });

  it('show a second member only what is new to them', async () => {
    expect(await states(second)).toEqual(['home.item:todo', 'home.search:todo']);
  });
});

describe('the first steps, with AI on and storage set up', () => {
  const spies: jest.SpyInstance[] = [];
  let identify: jest.SpyInstance;

  beforeAll(() => {
    identify = hold(CaptureIdentifyHandler);
    const config = w.app.get(AiConfigService, { strict: false });
    spies.push(
      jest.spyOn(config, 'isEnabled').mockResolvedValue(true),
      jest.spyOn(config, 'assertEnabled').mockResolvedValue(),
      jest.spyOn(w.app.get(StorageConfigService, { strict: false }), 'resolve').mockResolvedValue({ configured: true, config: {} as never }),
    );
  });

  afterAll(() => [identify, ...spies].forEach((spy) => spy.mockRestore()));

  it('ask for a photo and a question, with a question about their own place', async () => {
    expect(await states(second)).toEqual(['home.photo:todo', 'home.ask:todo']);
    expect((await steps(second))[1]!.detail).toBe('"What is in Pantry?"');
  });

  it('ticks the photo step on an accepted capture, not on a photo alone', async () => {
    const photo = await keep(w, second, await picture(400, 300));
    const capture = await made<{ id: string; photos: Array<{ id: string }> }>(w, second, '/captures', { evidenceIds: [photo.id], placeId: shelf });
    await w.app.get(CaptureResults, { strict: false }).ready(w.households.orgIds[0], capture.id, [{ photoId: capture.photos[0]!.id, name: 'Jar' }]);
    expect(await states(second)).toContain('home.photo:todo');
    const view = await get<{ proposals: Array<{ id: string }> }>(w, second, `/captures/${capture.id}`);
    const res = await w.app.inject({
      method: 'POST',
      url: `/api/captures/${capture.id}/accept`,
      headers: { authorization: `Bearer ${second}`, 'idempotency-key': randomUUID() },
      payload: { proposalIds: [view.proposals[0]!.id] },
    });
    expect([res.statusCode < 300, res.statusCode < 300 ? '' : res.body]).toEqual([true, '']);
    expect(await states(second)).toContain('home.photo:done');
  });

  it('ticks the question step on a finished answer', async () => {
    const ai = scripted();
    const service = w.app.get(AiService, { strict: false });
    spies.push(
      jest.spyOn(service, 'forUser').mockImplementation((userId, scope) => {
        ai.harness.addUserKey(userId, 'sk-invented', ['fake-model']);
        ai.harness.setDefaultModel(userId, { provider: 'openai', modelId: 'fake-model' });
        return ai.harness.ai.forUser(userId, { orgId: scope!.orgId });
      }),
    );
    ai.play(says('A jar.'));
    const res = await call(w, second, 'POST', `/conversations/${randomUUID()}/messages`, { text: 'What is in Pantry?' });
    expect(res.statusCode).toBe(200);
    expect(await states(second)).toContain('home.ask:done');
  });
});
