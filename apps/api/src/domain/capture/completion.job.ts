import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_PRICING, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { CAPTURE_COMPLETE_FEATURE_ID } from '../../platform/ai/capture-complete.feature';
import { PrismaService } from '../../prisma/prisma.service';
import { EvidenceService } from '../evidence/evidence.service';
import { askTwice, onAiJobError, usageOf } from './capture.ai';
import { CAPTURE_COMPLETE_JOB } from './capture.job-types';
import { COMPLETION_INSTRUCTIONS, COMPLETION_SCHEMA_NAME, completionInput, completionResultSchema } from './completion.schema';
import { pdfPages } from './invoice.pages';

const payloadSchema = z.object({ orgId: z.uuid(), completionId: z.uuid() });
const MAX_PDF_PAGES = 10;

/** Reads the files added to one item, as the person who added them. Nothing read is logged. */
@Injectable()
export class CaptureCompleteHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_COMPLETE_JOB;
  readonly label = 'Read a file added to an item';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(CaptureCompleteHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly evidence: EvidenceService,
    private readonly config: ConfigService,
    @Optional() private readonly ai?: AiService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { orgId, completionId } = payloadSchema.parse(job.payload);
    const save = (data: Prisma.ItemCompletionUpdateManyMutationInput) =>
      this.prisma.runInOrg(orgId, (tx) => tx.itemCompletion.updateMany({ where: { id: completionId, status: 'waiting' }, data }));
    const fail = (code: string) => save({ status: 'failed', code });
    try {
      const found = await this.prisma.runInOrg(orgId, async (tx) => {
        const row = await tx.itemCompletion.findFirst({ where: { id: completionId, status: 'waiting' } });
        if (!row) return null;
        // What is known, for the model: the item's own words, no place and no person.
        const product = await tx.product.findUnique({
          where: { id: row.productId },
          select: { name: true, brand: true, model: true, description: true, categoryId: true, attributes: true },
        });
        const files = await tx.evidence.findMany({ where: { id: { in: row.evidenceIds } }, select: { id: true, mimeType: true } });
        return product && { row, product, files };
      });
      if (!found) return void (await fail('PHOTO_UNREADABLE'));
      const { row, product, files } = found;
      if (!this.ai) return void (await fail('AI_DISABLED'));
      if (!row.userId) return void (await fail('IDENTIFY_FAILED'));

      // In the order of the row: the answer names files by number.
      const sent: Array<{ mimeType: string; base64: string }> = [];
      for (const id of row.evidenceIds) {
        const mimeType = files.find((file) => file.id === id)?.mimeType;
        if (mimeType === 'application/pdf') {
          const bytes = await this.evidence.pdfBytes(orgId, id);
          if (bytes) sent.push({ mimeType, base64: (await pdfPages(bytes, 1, MAX_PDF_PAGES).catch(() => bytes)).toString('base64') });
        } else {
          const [picture] = await this.evidence.forModel(orgId, [id]);
          if (picture) sent.push({ mimeType: picture.mimeType, base64: picture.bytes.toString('base64') });
        }
      }
      if (sent.length !== row.evidenceIds.length) return void (await fail('PHOTO_UNREADABLE'));

      const client = this.ai.forUser(row.userId, { orgId, jobId: job.id, feature: CAPTURE_COMPLETE_FEATURE_ID });
      const response = await askTwice(() =>
        client.respondStructured({
          schema: completionResultSchema,
          schemaName: COMPLETION_SCHEMA_NAME,
          instructions: COMPLETION_INSTRUCTIONS,
          input: completionInput(product, sent),
        }),
      );
      const { model, costUsd } = await usageOf(this.pricing, response);
      await save({ status: 'done', result: response.parsed as Prisma.InputJsonValue, model, costUsd });
      this.logger.log(`job ${job.id}: read ${sent.length} file(s) for completion ${completionId}`);
    } catch (error) {
      await onAiJobError({ job, sessionId: completionId, error, fail, config: this.config, logger: this.logger, maxAttempts: this.profile.maxAttempts });
    }
  }
}
