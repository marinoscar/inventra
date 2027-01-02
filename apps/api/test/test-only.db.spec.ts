// A production process offers no way in without a provider and no recorded AI
// (#47), even when it is asked for one.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

describe('the app booted as production', () => {
  const before = { NODE_ENV: process.env.NODE_ENV, AI_RECORDED_FIXTURES: process.env.AI_RECORDED_FIXTURES };
  let app: NestFastifyApplication;

  beforeAll(async () => {
    process.env.NODE_ENV = 'production';
    process.env.AI_RECORDED_FIXTURES = __dirname;
    const { createApp } = require('../src/main') as typeof import('../src/main');
    app = await createApp();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    Object.assign(process.env, before);
    if (before.AI_RECORDED_FIXTURES === undefined) delete process.env.AI_RECORDED_FIXTURES;
  });

  it('has no test sign-in', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email: 'anyone@example.test', role: 'admin' } });
    expect(res.statusCode).toBe(404);
  });

  it('has no recorded AI provider', () => {
    const { aiProviderDefinitions } = require('@marinoscar/platform-api/ai') as typeof import('@marinoscar/platform-api/ai');
    expect(aiProviderDefinitions().map((each) => each.id)).not.toContain('recorded');
    expect(aiProviderDefinitions().length).toBeGreaterThan(0);
  });
});
