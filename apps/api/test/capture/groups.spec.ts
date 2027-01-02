// The rules of a capture's groups (#120) that need no database: how photos are
// grouped and numbered, what the groups make of a capture, which things two
// groups saw are one, and one thing with many photos. Every record is
// invented.
import {
  createAiRuntimeHarness,
  FAKE_TEXT_MODEL_CAPABILITIES,
  HARNESS_MODEL,
  HARNESS_ORG,
  HARNESS_USER,
} from '@marinoscar/platform-api/ai/testing';
import { AiError, registerAiFeature } from '@marinoscar/platform-api/ai';
import type { Job } from '@marinoscar/platform-api/jobs';
import { GROUP_SIZE, MAX_GROUP_PROPOSALS, MAX_MODEL_PHOTOS, MAX_PHOTOS, MAX_PROPOSALS } from '@app/shared';

import { newProposalSchema, type NewProposal } from '../../src/domain/capture/capture.schemas';
import { planMerges, type Mergeable } from '../../src/domain/capture/group-merge';
import { captureStatusOf, planGroups, positionOf, PERSON_POSITION, progressOf } from '../../src/domain/capture/group-state';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { toProposals, withoutLostPhotos, withRest } from '../../src/domain/capture/identify.map';
import { CAPTURE_IDENTIFY_FEATURE } from '../../src/platform/ai/capture-identify.feature';

beforeAll(() => registerAiFeature(CAPTURE_IDENTIFY_FEATURE));

const ids = (count: number) => Array.from({ length: count }, (_, index) => `${String(index + 1).padStart(8, '0')}-1111-4111-8111-111111111111`);

describe('grouping', () => {
  it('has the limits the web and the API share', () => {
    expect([MAX_PHOTOS, MAX_PROPOSALS, GROUP_SIZE, MAX_GROUP_PROPOSALS, MAX_MODEL_PHOTOS]).toEqual([40, 200, 5, 40, 10]);
  });

  it('puts 36 photos into 8 groups of five in order, and all of one thing into one', () => {
    const photos = ids(36);
    const groups = planGroups(photos, 'several');
    expect(groups.map((group) => group.length)).toEqual([5, 5, 5, 5, 5, 5, 5, 1]);
    expect(groups.flat()).toEqual(photos);
    expect(planGroups(photos, 'one')).toEqual([photos]);
    expect(planGroups([], 'several')).toEqual([]);
  });

  it('numbers each group within its own band, below what a person makes', () => {
    expect([positionOf(1, 0), positionOf(1, 39), positionOf(2, 0), positionOf(8, 39)]).toEqual([1, 40, 41, 320]);
    expect(positionOf(MAX_PHOTOS, MAX_GROUP_PROPOSALS - 1)).toBeLessThan(PERSON_POSITION);
  });
});

describe('what the groups make of a capture', () => {
  const none = { total: 0, open: 0 };

  it.each([
    [['done', 'waiting'], none, 'processing'],
    [['failed', 'working'], { total: 3, open: 0 }, 'processing'],
    [['failed', 'failed'], none, 'failed'],
    [['done', 'failed'], { total: 2, open: 2 }, 'ready'],
    // Nothing left to decide, but something could not be read.
    [['done', 'failed'], { total: 2, open: 0 }, 'ready'],
    [['done', 'done'], { total: 2, open: 0 }, 'done'],
    // Found nothing: it stays ready.
    [['done'], none, 'ready'],
    // Every failed group was dismissed.
    [[], none, 'done'],
  ])('%j with %j is %s', (groups, proposals, status) => {
    expect(captureStatusOf(groups, proposals)).toBe(status);
  });

  it('counts the photos of the groups that are done', () => {
    const groups = [
      { status: 'done', photos: 5 },
      { status: 'working', photos: 5 },
      { status: 'failed', photos: 2 },
    ];
    expect(progressOf(groups, 7)).toEqual({ donePhotos: 5, totalPhotos: 12, found: 7 });
  });
});

describe('the same thing in two groups', () => {
  let made = 0;
  const seen = (position: number, changes: Partial<Mergeable> = {}): Mergeable => ({
    id: `p${++made}`,
    position,
    status: 'ready',
    name: 'Cordless drill',
    categoryId: 'tools',
    attributes: {},
    question: null,
    editedFields: [],
    labelPhotoId: null,
    labelReading: null,
    photoReading: null,
    ...changes,
  });
  const model = { brand: 'Invented Co', model: 'DX-2' };
  const plan = (fresh: Mergeable[], others: Mergeable[]) => planMerges(fresh, others).map((merge) => [merge.keeperId, merge.goneId, merge.sure]);

  it('is one by a barcode or a brand and model number, into the earlier one, whichever finished first', () => {
    const [early, late] = [seen(1, model), seen(41, model)];
    expect(plan([late], [early])).toEqual([[early.id, late.id, true]]);
    expect(plan([early], [late])).toEqual([[early.id, late.id, true]]);
    const coded = [seen(2, { labelText: '4 006381 333931' }), seen(42, { name: 'Other', labelText: '4006381333931' })];
    expect(plan([coded[1]!], [coded[0]!])).toEqual([[coded[0]!.id, coded[1]!.id, true]]);
  });

  it('asks when it is only likely, and leaves a similar name alone', () => {
    const power = { attributes: { power_source: 'battery' } };
    const [early, late] = [seen(1, power), seen(41, power)];
    expect(plan([late], [early])).toEqual([[early.id, late.id, false]]);
    expect(plan([seen(41)], [seen(1)])).toEqual([]);
    // A detail such as a material is no barcode.
    const steel = { extraDetails: [{ label: 'Material', value: 'stainless steel' }] };
    expect(plan([seen(41, { ...steel, name: 'Kettle' })], [seen(1, { ...steel, name: 'Ladder' })])).toEqual([]);
  });

  it('never merges into what was decided or being read, nor drops what a person gave', () => {
    const late = () => seen(41, model);
    for (const other of [
      { status: 'accepted' },
      { status: 'rejected' },
      { photoReading: 'reading' },
    ]) {
      expect(plan([late()], [seen(1, { ...model, ...other })])).toEqual([]);
    }
    const early = seen(1, model);
    for (const typed of [{ editedFields: ['name'] }, { labelPhotoId: 'photo' }]) {
      expect(plan([early], [seen(41, { ...model, ...typed })])).toEqual([]);
    }
    // What a person typed on the earlier one stays, with the later one folded in.
    const edited = seen(1, { ...model, editedFields: ['name'] });
    expect(plan([late()], [edited])).toHaveLength(1);
  });

  it('is still one when a question is open, except a second "One or two?"', () => {
    const ask = (kind: 'choice' | 'same_thing') => ({ question: { kind, text: 'Which?', detail: null, options: [] } as Mergeable['question'] });
    const pair = (keeper: Partial<Mergeable>, gone: Partial<Mergeable>) => plan([seen(41, { ...model, ...gone })], [seen(1, { ...model, ...keeper })]);

    expect(pair(ask('choice'), {})).toHaveLength(1);
    expect(pair(ask('same_thing'), {})).toHaveLength(1);
    expect(pair({}, ask('same_thing'))).toHaveLength(1);
    expect(pair(ask('choice'), ask('same_thing'))).toEqual([]);
    // A likely match would ask something itself, so it never adds to a question.
    const likely = { attributes: { power_source: 'battery' } };
    expect(plan([seen(41, likely)], [seen(1, { ...likely, ...ask('choice') })])).toEqual([]);
  });

  it('merges one thing once: two of a group stay two', () => {
    const other = seen(1, model);
    expect(plan([seen(41, model), seen(42, model)], [other])).toHaveLength(1);
  });
});

describe('one thing with many photos', () => {
  it('keeps the photos the model was not sent', () => {
    const photos = ids(12);
    const [item] = withRest(toProposals({ objects: [] }, photos), photos.slice(10));
    expect(item).toBeUndefined();
    const [kept] = withRest([{ name: 'Lamp', photos: [{ photoId: photos[0]!, box: null }] }], photos.slice(10));
    expect(kept!.photos!.map((photo) => photo.photoId)).toEqual([photos[0], photos[10], photos[11]]);
  });

  it('leaves out a photo deleted while it was read, and what was only seen in it', () => {
    const [a, b] = ids(2) as [string, string];
    const proposal = newProposalSchema.parse({
      name: 'Hammer',
      categoryId: 'tools',
      photoId: b,
      photos: [
        { photoId: a, box: null },
        { photoId: b, box: null },
      ],
      sources: [{ field: 'brand', photoId: b }],
      question: {
        kind: 'same_thing',
        text: 'One hammer or two?',
        options: [{ id: 'two', label: 'Two' }],
        split: { photoIds: [b], quantity: 1, countIsCertain: true },
      },
    });
    expect(withoutLostPhotos(proposal, new Set([a]))).toMatchObject({ photoId: a, photos: [{ photoId: a }], sources: [], question: null });
    expect(withoutLostPhotos(proposal, new Set())).toBeNull();
    const unseen = newProposalSchema.parse({ name: 'Rope' });
    expect(withoutLostPhotos(unseen, new Set())).toEqual(unseen);
  });
});

describe('the identify job of one group', () => {
  const photos = ids(12).map((id, index) => ({ id, evidenceId: `e${index}`, position: index + 1 }));
  const object = {
    photo: 1, name: 'Floor lamp', description: null, brand: null, model: null, category: 'general', attributes: [], extraDetails: [],
    quantity: 1, countIsCertain: true, looks: null, usedFor: null, alsoCalled: [], labelText: null, expiresOn: null, box: null,
    confidence: 0.9, photos: [], sources: [], maybeSameAs: null,
  };

  function setup(responses: () => { outputText: string }) {
    const harness = createAiRuntimeHarness({
      models: [{ modelId: HARNESS_MODEL, capabilities: { ...FAKE_TEXT_MODEL_CAPABILITIES, inputModalities: ['text', 'image'] } }],
      defaultModel: { provider: 'openai', modelId: HARNESS_MODEL },
      fake: { responses },
    });
    const results = {
      claim: jest.fn().mockResolvedValue({ id: 'g', userId: HARNESS_USER, subject: 'one', photos }),
      ready: jest.fn(async (..._args: unknown[]) => null),
      failGroup: jest.fn().mockResolvedValue(null),
    };
    const evidence = {
      forModel: jest.fn(async (_org: string, wanted: string[]) =>
        wanted.map((evidenceId) => ({ evidenceId, mimeType: 'image/webp', bytes: Buffer.from('invented') })),
      ),
      frameByAi: jest.fn(),
    };
    const handler = new CaptureIdentifyHandler(
      { register: jest.fn() } as never,
      results as never,
      evidence as never,
      { get: (_key: string, fallback?: unknown) => fallback } as never,
      harness.ai,
    );
    const run = () => handler.process({ id: 'job-1', attempts: 1, rateLimitHits: 0, payload: { sessionId: ids(1)[0], orgId: HARNESS_ORG } } as unknown as Job);
    return { harness, results, evidence, run };
  }

  it('sends the model ten photos of it and keeps them all with the item', async () => {
    const { harness, results, evidence, run } = setup(() => ({ outputText: JSON.stringify({ showsPlace: false, showsDocument: false, objects: [object], strayPhotos: [] }) }));
    await run();
    expect(evidence.forModel.mock.calls[0]![1]).toHaveLength(MAX_MODEL_PHOTOS);
    const sent = JSON.stringify(harness.fake.callsTo('responses.create')[0]!.request!.input);
    expect(sent.match(/data:image/g)).toHaveLength(MAX_MODEL_PHOTOS);
    const [item] = results.ready.mock.calls[0]![2] as NewProposal[];
    expect(item!.photos!.map((photo) => photo.photoId)).toEqual(photos.map((photo) => photo.id));
  });

  it('fails the group at once when the day’s AI limit is reached, instead of waiting for tomorrow', async () => {
    const { results, run } = setup(() => {
      throw new AiError('AI_RATE_LIMITED', 'Today is used up', { retryAfterMs: 3_600_000, details: { window: 'day' } });
    });
    await run();
    expect(results.failGroup).toHaveBeenCalledWith(HARNESS_ORG, ids(1)[0], 'AI_RATE_LIMITED', undefined);
  });
});
