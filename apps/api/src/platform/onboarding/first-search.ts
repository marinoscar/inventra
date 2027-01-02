// "One search when AI is off" is a first-run step (issue #50). A search leaves
// no record of its own, so the first one a person makes is remembered in their
// settings, as a time only: never what they searched for.
import { Injectable, Logger } from '@nestjs/common';
import { UserSettingsService, type UserSettingsNamespace } from '@marinoscar/platform-api/settings';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { isSliceEnabled } from '../slices/manifest';

const KEY = 'firstRun';
const schema = z.object({ searchedAt: z.string().max(40).optional() }).strict();

type FirstRun = z.infer<typeof schema>;

export const FIRST_RUN_USER_SETTINGS = {
  key: KEY,
  description: 'When this person first searched. Never what they searched for.',
  schema,
  patchSchema: schema,
  merge: (current: FirstRun | undefined, patch: FirstRun | null | undefined) => (patch === null ? undefined : patch === undefined ? current : { ...current, ...patch }),
} as unknown as UserSettingsNamespace;

export function hasSearched(settings: unknown): boolean {
  return Boolean((settings as Record<string, { searchedAt?: string }> | null)?.[KEY]?.searchedAt);
}

@Injectable()
export class FirstSearchRecorder {
  private readonly logger = new Logger(FirstSearchRecorder.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: UserSettingsService,
  ) {}

  /** Writes once per person. A failure is logged and never fails the search. */
  async searched(userId: string): Promise<void> {
    if (!isSliceEnabled('onboarding')) return;
    try {
      const row = await this.prisma.userSettings.findUnique({ where: { userId }, select: { value: true } });
      if (hasSearched(row?.value)) return;
      // Creates the row with the defaults for a person who has none yet.
      if (!row) await this.settings.getSettings(userId);
      await this.settings.patchSettings(userId, { [KEY]: { searchedAt: new Date().toISOString() } } as never);
    } catch (error) {
      this.logger.warn(`The first search was not recorded: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
