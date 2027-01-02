// The AI provider `recorded` (#47): the platform's fake adapter, answering from
// files. Registered by `../ai.config.ts` only while `recorded.guard.ts` allows it,
// and loaded only then: production never loads this file or the fake.
import { Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { AiCoreModule, AiProviderRegistry, registerAiProvider } from '@marinoscar/platform-api/ai';
import { FakeAiProvider } from '@marinoscar/platform-api/ai/testing';
import { z } from 'zod';

import { recordedAnswers } from './recorded.answers';

export const RECORDED_PROVIDER_ID = 'recorded';
export const RECORDED_MODEL_ID = 'recorded-model';

export function registerRecordedAi(directory: string): void {
  const logger = new Logger('RecordedAi');
  const answers = recordedAnswers(directory);

  @Injectable()
  class RecordedAdapter implements OnModuleInit {
    constructor(private readonly registry: AiProviderRegistry) {}

    onModuleInit(): void {
      this.registry.register(
        new FakeAiProvider({
          id: RECORDED_PROVIDER_ID,
          displayName: 'Recorded answers (test only)',
          models: [RECORDED_MODEL_ID],
          // The whole conversation is sent each round-trip, so an answer depends on the input alone.
          supportsPreviousResponseId: false,
          responses: async (request) => {
            try {
              return await answers(request as Parameters<typeof answers>[0]);
            } catch (error) {
              logger.error(error instanceof Error ? error.message : String(error));
              throw error;
            }
          },
        }),
      );
    }
  }

  @Module({ imports: [AiCoreModule], providers: [RecordedAdapter] })
  class RecordedAiModule {}

  registerAiProvider({
    id: RECORDED_PROVIDER_ID,
    label: 'Recorded answers (test only)',
    module: RecordedAiModule,
    settingsSchema: z.object({}),
    defaults: {},
    requiresKey: false,
  });
}
