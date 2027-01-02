// Which model a capture runs on when the person has chosen none: the app's
// resolver under the platform's real `AiService`, with its fake provider.
import {
  createAiRuntimeHarness,
  FAKE_TEXT_MODEL_CAPABILITIES,
  HARNESS_ORG,
  HARNESS_USER,
  type AiRuntimeHarness,
  type AiRuntimeHarnessOptions,
} from '@marinoscar/platform-api/ai/testing';
import { AiProviderRegistry, registerAiFeature, UsableModelsService } from '@marinoscar/platform-api/ai';
import type { Job } from '@marinoscar/platform-api/jobs';

import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { CAPTURE_IDENTIFY_FEATURE } from '../../src/platform/ai/capture-identify.feature';
import { CAPTURE_PLACE_FEATURE } from '../../src/platform/ai/capture-place.feature';
import { FeatureTargetResolver } from '../../src/platform/ai/feature-target.resolver';

beforeAll(() => {
  registerAiFeature(CAPTURE_IDENTIFY_FEATURE);
  registerAiFeature(CAPTURE_PLACE_FEATURE);
});

const sees = { ...FAKE_TEXT_MODEL_CAPABILITIES, inputModalities: ['text', 'image'] as Array<'text' | 'image'> };
const blind = { ...FAKE_TEXT_MODEL_CAPABILITIES, capabilities: ['responses' as const], inputModalities: ['text' as const] };
// `a-text-model` comes first in the list, so picking by order alone would fail.
const MODELS = [
  { modelId: 'a-text-model', capabilities: blind },
  { modelId: 'b-off-model', capabilities: sees, enabled: false },
  { modelId: 'c-seeing-model', capabilities: sees },
  { modelId: 'd-seeing-model', capabilities: sees },
];

function harnessOf(options: AiRuntimeHarnessOptions = {}): AiRuntimeHarness {
  const harness: AiRuntimeHarness = createAiRuntimeHarness({
    models: MODELS,
    fake: { responses: () => ({ outputText: JSON.stringify({ showsPlace: false, showsDocument: false, objects: [], strayPhotos: [] }) }) },
    // Reads the harness's own services, as the app's resolver reads the app's.
    targetResolver: new FeatureTargetResolver({
      get: (token: unknown) =>
        token === AiProviderRegistry ? harness.registry : token === UsableModelsService ? harness.usableModels : harness.prisma,
    } as never),
    ...options,
  });
  return harness;
}

async function identify(harness: AiRuntimeHarness) {
  const results = {
    claim: jest.fn().mockResolvedValue({ id: 'g', userId: HARNESS_USER, subject: 'several', photos: [{ id: 'p', evidenceId: 'e', position: 1 }] }),
    watchedAt: jest.fn().mockResolvedValue(new Date()),
    ready: jest.fn().mockResolvedValue({ status: 'ready', ended: true, found: 0, userId: HARNESS_USER }),
    failGroup: jest.fn().mockResolvedValue(null),
  };
  const evidence = { forModel: jest.fn().mockResolvedValue([{ evidenceId: 'e', mimeType: 'image/webp', bytes: Buffer.from('invented') }]) };
  const handler = new CaptureIdentifyHandler(
    { register: jest.fn() } as never,
    results as never,
    evidence as never,
    { get: (_key: string, fallback?: unknown) => fallback } as never,
    harness.ai,
  );
  await handler.process({
    id: 'job-1',
    attempts: 1,
    rateLimitHits: 0,
    payload: { sessionId: '44444444-4444-4444-8444-444444444444', orgId: HARNESS_ORG },
  } as unknown as Job);
  const used = harness.fake.callsTo('responses.create')[0]?.request?.model;
  return { used, failed: results.failGroup.mock.calls[0]?.[2] as string | undefined, results };
}

describe('the model of a capture', () => {
  it('is the first enabled model that reads pictures when the person chose none', async () => {
    const { used, failed, results } = await identify(harnessOf());
    expect([used, failed]).toEqual(['c-seeing-model', undefined]);
    expect(results.ready).toHaveBeenCalled();
  });

  it('is found for reading a place too', async () => {
    const harness = harnessOf();
    await harness.ai
      .forUser(HARNESS_USER, { orgId: HARNESS_ORG, feature: CAPTURE_PLACE_FEATURE.id })
      .respond({ input: 'invented' });
    expect(harness.fake.callsTo('responses.create')[0]?.request?.model).toBe('c-seeing-model');
  });

  it('is found with the deployment key too', async () => {
    const { used } = await identify(harnessOf({ userKey: false, orgKey: true, policy: { keyPolicy: 'byok_with_org_fallback' } }));
    expect(used).toBe('c-seeing-model');
  });

  it("is only one the person's key reaches", async () => {
    const { used } = await identify(harnessOf({ reachable: ['a-text-model', 'd-seeing-model'] }));
    expect(used).toBe('d-seeing-model');
  });

  it("is the person's default when it reads pictures, else another that does", async () => {
    const chosen = await identify(harnessOf({ defaultModel: { provider: 'openai', modelId: 'd-seeing-model' } }));
    expect(chosen.used).toBe('d-seeing-model');
    const unfit = await identify(harnessOf({ defaultModel: { provider: 'openai', modelId: 'a-text-model' } }));
    expect(unfit.used).toBe('c-seeing-model');
  });

  it('fails with a code the screen can explain when none qualifies', async () => {
    const harness = harnessOf({ reachable: ['a-text-model'] });
    const { used, failed } = await identify(harness);
    expect([used, failed]).toEqual([undefined, 'AI_MODEL_NOT_ENABLED']);
  });
});
