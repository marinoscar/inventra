// =============================================================================
// The onboarding manifest: the facts and steps this app has
// =============================================================================
//
// Registered at import time by `./onboarding.slice.ts`, before bootstrap. A
// FACT is the only thing that may read anything (the database, the Doctor, a
// feature switch) and is resolved at most once per request, only when a step
// that applies needs it; a STEP is data plus two synchronous functions over
// facts. A step id is permanent (it is stored in a user's `skipped` list).
//
// The platform ships nine steps; this app keeps the ones whose page exists in
// the slices it mounts (a step that links to `/admin/settings/storage` makes no
// sense without the storage slice) and that an administrator acts on, then adds
// its own: the household's first steps (issue #50). Their state is read from
// what is really there; there is no sample data.
// =============================================================================

import {
  ONBOARDING_FACTS,
  ONBOARDING_STEP_IDS,
  PLATFORM_ONBOARDING_FACTS,
  PLATFORM_ONBOARDING_STEPS,
  registerOnboardingFact,
  registerOnboardingStep,
  type OnboardingFactDef,
  type OnboardingFacts,
  type OnboardingRequestContext,
  type OnboardingStepDef,
} from '@marinoscar/platform-api/onboarding';

import { PrismaService } from '../../prisma/prisma.service';
import type { EnabledSlices, SliceId } from '../slices/slice';
import { hasSearched } from './first-search';

/** The slice whose page a platform step links to; a step not listed is always kept. */
const STEP_OWNER: Readonly<Record<string, SliceId>> = {
  [ONBOARDING_STEP_IDS.STORAGE]: 'storage',
  [ONBOARDING_STEP_IDS.EMAIL]: 'email',
  [ONBOARDING_STEP_IDS.AI]: 'ai',
  [ONBOARDING_STEP_IDS.PUSH]: 'notifications',
  [ONBOARDING_STEP_IDS.BACKUP]: 'db-backup',
};

export const HOME_PROGRESS_FACT = 'home.progress';
export const HOME_STORAGE_FACT = 'home.storageReady';

/** What the caller's household has, and what the caller has done in it. */
export interface HomeProgress {
  property: { name: string; mine: boolean } | null;
  place: { name: string; mine: boolean } | null;
  addedByMe: boolean;
  answeredByMe: boolean;
  searched: boolean;
}

async function homeProgress(ctx: OnboardingRequestContext): Promise<HomeProgress> {
  const { id: userId, activeOrgId: orgId } = ctx.caller;
  if (!orgId) throw new Error('no active household');
  const prisma = ctx.get(PrismaService);
  const settings = await prisma.userSettings.findUnique({ where: { userId }, select: { value: true } });
  const household = await prisma.runInOrg(
    orgId,
    async (tx) => {
      const first = { where: { archivedAt: null }, orderBy: { createdAt: 'asc' }, select: { name: true, createdByUserId: true } } as const;
      const property = await tx.property.findFirst(first);
      const place = await tx.place.findFirst(first);
      // A counted thing leaves a receive; a single one leaves only the product it made.
      const added =
        (await tx.product.findFirst({ where: { createdByUserId: userId }, select: { id: true } })) ??
        (await tx.inventoryMovement.findFirst({ where: { kind: 'receive', actorUserId: userId }, select: { id: true } })) ??
        (await tx.captureAccept.findFirst({ where: { undoneAt: null, session: { userId } }, select: { id: true } }));
      const answered = await tx.message.findFirst({ where: { role: 'assistant', status: 'done', conversation: { userId } }, select: { id: true } });
      const named = (row: { name: string; createdByUserId: string | null } | null) => row && { name: row.name, mine: row.createdByUserId === userId };
      return { property: named(property), place: named(place), addedByMe: Boolean(added), answeredByMe: Boolean(answered) };
    },
    { userId },
  );
  return { ...household, searched: hasSearched(settings?.value) };
}

export const APP_ONBOARDING_FACTS: readonly OnboardingFactDef[] = [
  { id: HOME_PROGRESS_FACT, resolve: homeProgress },
  {
    id: HOME_STORAGE_FACT,
    resolve: async (ctx) => {
      // Loaded lazily and by token: the storage slice may not be mounted.
      const { StorageConfigService } = require('@marinoscar/platform-api/storage') as typeof import('@marinoscar/platform-api/storage');
      try {
        return (await ctx.get(StorageConfigService).resolve()).configured;
      } catch {
        return false;
      }
    },
  },
];

const progress = (facts: OnboardingFacts) => facts[HOME_PROGRESS_FACT] as HomeProgress;
const status = (done: boolean, detail?: string) => ({ status: done ? ('done' as const) : ('todo' as const), detail });
/** A photo can be read only with AI on and somewhere to keep it. */
const canPhotograph = (facts: OnboardingFacts) => Boolean(facts[ONBOARDING_FACTS.AI_ENABLED] && facts[HOME_STORAGE_FACT]);
const aiOn = (facts: OnboardingFacts) => Boolean(facts[ONBOARDING_FACTS.AI_ENABLED]);

const home = { audience: 'user', tier: 'recommended', skippable: false } as const;
const photoFacts = [HOME_PROGRESS_FACT, HOME_STORAGE_FACT, ONBOARDING_FACTS.AI_ENABLED];
const askFacts = [HOME_PROGRESS_FACT, ONBOARDING_FACTS.AI_ENABLED];

/**
 * The household's first steps. The first two are the household's: a member who
 * joins one that already has them does not see them. The rest are the person's.
 */
export const APP_ONBOARDING_STEPS: readonly OnboardingStepDef[] = [
  {
    ...home,
    id: 'home.property',
    order: 1,
    title: 'Add your home',
    description: 'A home, a cabin or a storage unit: where your things are.',
    actionLabel: 'Start',
    href: '/properties?add=property',
    permission: 'places:write',
    facts: [HOME_PROGRESS_FACT],
    applies: (facts) => progress(facts).property?.mine !== false,
    evaluate: (facts) => status(progress(facts).property !== null),
  },
  {
    ...home,
    id: 'home.place',
    order: 2,
    title: 'Add a place',
    description: 'A room, a cupboard or a shelf.',
    actionLabel: 'Start',
    href: '/properties?add=place',
    permission: 'places:write',
    facts: [HOME_PROGRESS_FACT],
    applies: (facts) => progress(facts).place?.mine !== false,
    evaluate: (facts) => status(progress(facts).place !== null),
  },
  {
    ...home,
    id: 'home.photo',
    order: 3,
    title: 'Take a photo of a shelf',
    description: 'See what Inventra finds',
    actionLabel: 'Start',
    href: '/capture',
    permission: 'capture:use',
    facts: photoFacts,
    applies: canPhotograph,
    evaluate: (facts) => status(progress(facts).addedByMe),
  },
  {
    // The same step where a photo cannot be read. Someone who may not take
    // photos, while others can, has no step here.
    ...home,
    id: 'home.item',
    order: 3,
    title: 'Add one item',
    description: 'Type its name and say where it is',
    actionLabel: 'Start',
    href: '/inventory/new',
    permission: 'inventory:write',
    facts: photoFacts,
    applies: (facts) => !canPhotograph(facts),
    evaluate: (facts) => status(progress(facts).addedByMe),
  },
  {
    ...home,
    id: 'home.ask',
    order: 4,
    title: 'Ask a question',
    description: 'About something you have',
    actionLabel: 'Start',
    href: '/',
    permission: 'ask:use',
    facts: askFacts,
    applies: aiOn,
    evaluate: (facts) => {
      const { answeredByMe, place } = progress(facts);
      return status(answeredByMe, place ? `"What is in ${place.name}?"` : undefined);
    },
  },
  {
    ...home,
    id: 'home.search',
    order: 4,
    title: 'Search for it',
    description: 'Find something by its name',
    actionLabel: 'Start',
    href: '/search',
    permission: 'inventory:read',
    facts: askFacts,
    applies: (facts) => !aiOn(facts),
    evaluate: (facts) => status(progress(facts).searched),
  },
];

/** Registers the platform's facts and the administrator steps that fit `enabled`, then the app's. */
export function registerOnboardingManifest(enabled: EnabledSlices): void {
  registerOnboardingFact(...PLATFORM_ONBOARDING_FACTS);
  registerOnboardingStep(...PLATFORM_ONBOARDING_STEPS.filter((step) => {
    const owner = STEP_OWNER[step.id];
    // A person's first steps are the household's, not a profile picture.
    return step.audience === 'admin' && (owner === undefined || enabled.has(owner));
  }));
  registerOnboardingFact(...APP_ONBOARDING_FACTS);
  registerOnboardingStep(...APP_ONBOARDING_STEPS);
}
