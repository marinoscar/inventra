import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_PRICING, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { NotificationsService } from '@marinoscar/platform-api/notifications';
import { z } from 'zod';

import { CAPTURE_INVOICE_FEATURE_ID } from '../../platform/ai/capture-invoice.feature';
import { EvidenceService } from '../evidence/evidence.service';
import { announceReady } from './capture.announce';
import { askTwice, onAiJobError, usageOf } from './capture.ai';
import { CAPTURE_INVOICE_JOB } from './capture.job-types';
import { CaptureResults } from './capture.results';
import type { Settled } from './capture.scope';
import { INVOICE_LINE_LOOKUP, type InvoiceLineLookup } from './invoice.lookup';
import { readPart, type PartPlan } from './invoice.map';
import { pdfPages } from './invoice.pages';
import { INVOICE_INSTRUCTIONS, invoiceInput, type InvoicePart } from './invoice.prompt';
import { INVOICE_SCHEMA_NAME, invoiceResultSchema } from './invoice.schema';

const payloadSchema = z.object({ sessionId: z.uuid(), orgId: z.uuid(), groupId: z.uuid() });

/**
 * Reads one part of a receipt or order with AI, as the person who started the
 * capture. Only counts and codes are logged: never a line, a seller or a number.
 */
@Injectable()
export class CaptureInvoiceHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_INVOICE_JOB;
  readonly label = 'Read a receipt or order';
  readonly profile = { maxRuntimeMs: 10 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(CaptureInvoiceHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly results: CaptureResults,
    private readonly evidence: EvidenceService,
    private readonly config: ConfigService,
    @Optional() private readonly ai?: AiService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
    @Optional() @Inject(INVOICE_LINE_LOOKUP) private readonly lookup?: InvoiceLineLookup,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { sessionId, orgId, groupId } = payloadSchema.parse(job.payload);
    const fail = async (code: string) => this.announce(job, orgId, sessionId, await this.results.failGroup(orgId, sessionId, code, groupId));
    try {
      const claimed = await this.results.claimPart(orgId, sessionId, groupId);
      if (!claimed) return;
      const { userId, part, evidence } = claimed;
      if (!this.ai) return void (await fail('AI_DISABLED'));
      if (!userId) return void (await fail('IDENTIFY_FAILED'));
      const files = await this.files(orgId, part, evidence);
      if (!files.length) return void (await fail('PHOTO_UNREADABLE'));

      const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: CAPTURE_INVOICE_FEATURE_ID });
      const response = await askTwice(() =>
        client.respondStructured({
          schema: invoiceResultSchema,
          schemaName: INVOICE_SCHEMA_NAME,
          instructions: INVOICE_INSTRUCTIONS,
          input: invoiceInput(files),
        }),
      );
      const { result, lines } = readPart(response.parsed, part);
      const context = { orgId, userId, jobId: job.id };
      const found = this.lookup ? await Promise.all(lines.map((line) => this.lookup!.lookUp(line, context))) : lines;
      const settled = await this.results.readyLines(orgId, sessionId, groupId, result, found, await usageOf(this.pricing, response));
      this.logger.log(`job ${job.id}: ${found.length} line(s) for capture ${sessionId}`);
      await this.announce(job, orgId, sessionId, settled);
    } catch (error) {
      await onAiJobError({ job, sessionId, error, fail, config: this.config, logger: this.logger, maxAttempts: this.profile.maxAttempts });
    }
  }

  /** The pages of a PDF as a PDF of their own, or the pictures. */
  private async files(orgId: string, part: PartPlan, evidence: Map<string, string>): Promise<InvoicePart[]> {
    const ids = part.photoIds.flatMap((id) => evidence.get(id) ?? []);
    if (part.pageFrom !== null) {
      const bytes = ids[0] ? await this.evidence.pdfBytes(orgId, ids[0]) : null;
      return bytes ? [{ mimeType: 'application/pdf', base64: (await pdfPages(bytes, part.pageFrom, part.pageTo!)).toString('base64') }] : [];
    }
    return (await this.evidence.forModel(orgId, ids)).map(({ mimeType, bytes }) => ({ mimeType, base64: bytes.toString('base64') }));
  }

  private announce(job: Job, orgId: string, sessionId: string, settled: Settled | null): Promise<void> {
    return announceReady({
      notifications: this.notifications,
      watchedAt: () => this.results.watchedAt(orgId, sessionId),
      sessionId,
      settled,
      jobId: job.id,
      logger: this.logger,
    });
  }
}
