import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AI_PRICING, AiConfigService, AiService, type AiInputItem, type AiPricing } from '@marinoscar/platform-api/ai';
import type { Principal } from '@marinoscar/platform-api/core';
import { SystemSettingsService } from '@marinoscar/platform-api/settings';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

import { ASK_FEATURE_ID } from '../../platform/ai/ask.feature';
import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { PropertiesService } from '../places/properties.service';
import { AskToolsService } from './ask-tools.service';
import type { SendMessageInput } from './ask.schemas';
import { instructions } from './instructions';
import { answer, type Answer, type Step } from './loop';
import { proposalView, ProposedChangesService } from './proposed-changes.service';

const HISTORY = 12;
const HISTORY_CHARS = 600;

/** One frame of the answer's stream; the controller writes it. */
export type Emit = (event: 'start' | 'step' | 'delta' | 'proposal' | 'done' | 'error', data: object) => void;

const MESSAGE_SELECT = {
  id: true,
  role: true,
  content: true,
  status: true,
  errorCode: true,
  costUsd: true,
  sources: true,
  moves: true,
  attachments: true,
  createdAt: true,
  steps: { orderBy: { position: 'asc' }, select: { tool: true, label: true, durationMs: true, outcome: true } },
  proposals: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof MESSAGE_SELECT }>;
const messageView = ({ costUsd, proposals, ...row }: MessageRow) => ({
  ...row,
  costUsd: costUsd?.toNumber() ?? null,
  proposals: proposals.map(proposalView),
});
const conversationView = ({ id, title, createdAt, updatedAt }: { id: string; title: string; createdAt: Date; updatedAt: Date }) => ({
  id,
  title,
  createdAt,
  updatedAt,
});

const notFound = () => new NotFoundException('Conversation not found');

/**
 * A person's conversations in one household. Every read and write names both:
 * the household by row-level security, the person in the query. Logs carry
 * counts, codes and cost, never what was asked or answered.
 */
@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);
  /** The answers being written here, so that Stop reaches them at once. */
  private readonly running = new Map<string, AbortController>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: AskToolsService,
    private readonly properties: PropertiesService,
    private readonly settings: SystemSettingsService,
    private readonly ai: AiService,
    private readonly aiConfig: AiConfigService,
    private readonly proposals: ProposedChangesService,
    @Optional() private readonly evidence?: EvidenceService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
  ) {}

  list(principal: Principal, { page, pageSize }: { page: number; pageSize: number }) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const where = { userId: principal.userId };
      const total = await tx.conversation.count({ where });
      const rows = await tx.conversation.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
      return { items: rows.map(conversationView), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  get(principal: Principal, id: string) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const row = await tx.conversation.findFirst({ where: { id, userId: principal.userId } });
      if (!row) throw notFound();
      const messages = await tx.message.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'asc' }, select: MESSAGE_SELECT });
      return { ...conversationView(row), messages: messages.map(messageView) };
    });
  }

  remove(principal: Principal, id: string): Promise<void> {
    return inHousehold(this.prisma, principal, async (tx) => {
      const { count } = await tx.conversation.deleteMany({ where: { id, userId: principal.userId } });
      if (!count) throw notFound();
    });
  }

  /** Stops an answer being written. Doing it after it ended changes nothing. */
  async stop(principal: Principal, messageId: string): Promise<void> {
    await inHousehold(this.prisma, principal, async (tx) => {
      const where = { id: messageId, role: 'assistant', conversation: { userId: principal.userId } };
      if (!(await tx.message.count({ where }))) throw new NotFoundException('Message not found');
      await tx.message.updateMany({ where: { id: messageId, status: 'streaming' }, data: { status: 'stopped' } });
    });
    this.running.get(messageId)?.abort();
  }

  /**
   * Keeps the person's message, answers it and keeps the answer. What fails
   * before `start` rejects; after it, everything is a frame, and the answer is
   * never left `streaming`.
   */
  async send(principal: Principal, conversationId: string, input: SendMessageInput, { emit, signal }: { emit: Emit; signal: AbortSignal }): Promise<void> {
    // 403 AI_DISABLED before anything is kept; search still works.
    await this.aiConfig.assertEnabled(principal.activeOrgId);
    const { costLimitUsd } = await this.settings.getNamespace('ask');
    const timeZone = (await this.properties.list(principal, { archived: false, page: 1, pageSize: 1 })).items[0]?.timeZone ?? 'UTC';
    const { userMessageId, messageId, history, files } = await this.open(principal, conversationId, input);

    const stop = new AbortController();
    this.running.set(messageId, stop);
    let written = false;
    try {
      emit('start', { conversationId, userMessageId, messageId });
      const today = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(new Date());
      const result = await answer({
        client: this.ai.forUser(principal.userId, { orgId: principal.activeOrgId, feature: ASK_FEATURE_ID }),
        tools: this.tools.defined(principal, { via: 'ask', message: { id: userMessageId, text: input.text }, attachments: files }),
        instructions: instructions(today, files.length),
        input: [...history, { type: 'message', role: 'user', content: [{ type: 'text', text: input.text || '(No words, only files.)' }] }],
        costLimitUsd,
        pricing: this.pricing,
        signal: AbortSignal.any([signal, stop.signal]),
        stopped: () => this.isStopped(principal, messageId),
        onStep: ({ position, ...step }: Step) => emit('step', { index: position, ...step }),
      });
      const closed = await this.close(principal, messageId, result);
      written = true;
      // Kept only for an answer that ended well: a stopped one proposes nothing.
      const proposals = closed.status === 'done' ? await this.proposals.keep(principal, { conversationId, messageId }, result.proposals) : [];
      const message = { ...closed, proposals };
      this.logger.log(
        `message ${messageId}: ${message.status} code=${message.errorCode ?? '-'} steps=${result.steps.length} sources=${result.sources.length} cost=${result.costUsd ?? 'unknown'} ms=${Date.now() - message.createdAt.getTime()}`,
      );
      for (const proposal of proposals) emit('proposal', proposal);
      if (message.content) emit('delta', { text: message.content });
      if (message.status === 'failed') emit('error', { code: message.errorCode, message: 'That could not be answered.' });
      emit('done', { message });
    } finally {
      this.running.delete(messageId);
      if (!written) {
        await inHousehold(this.prisma, principal, (tx) =>
          tx.message.updateMany({ where: { id: messageId, status: 'streaming' }, data: { status: 'failed', errorCode: 'ASK_FAILED' } }),
        );
      }
    }
  }

  private async isStopped(principal: Principal, messageId: string): Promise<boolean> {
    const row = await inHousehold(this.prisma, principal, (tx) => tx.message.findUnique({ where: { id: messageId }, select: { status: true } }));
    return row?.status !== 'streaming';
  }

  /** The conversation (made on its first message), the person's message and the empty answer. */
  private async open(principal: Principal, conversationId: string, { text, evidenceIds = [] }: SendMessageInput) {
    const ids = [...new Set(evidenceIds.map((each) => each.toLowerCase()))];
    try {
      return await inHousehold(this.prisma, principal, async (tx, orgId) => {
        const found = await tx.conversation.findUnique({ where: { id: conversationId }, select: { userId: true } });
        if (found && found.userId !== principal.userId) throw notFound();
        if (!found) await tx.conversation.create({ data: { id: conversationId, orgId, userId: principal.userId, title: text.slice(0, 80) || 'Files' } });

        let files: { evidenceId: string; storageObjectId: string }[] = [];
        if (ids.length) {
          if (!this.evidence) throw new BadRequestException('Files are not available here');
          const rows = await this.evidence.filesOf(tx, ids);
          files = ids.map((id) => {
            const file = rows.find((row) => row.id === id);
            if (!file) throw new NotFoundException('File not found');
            if (!file.mimeType.startsWith('image/') && file.mimeType !== 'application/pdf') throw new BadRequestException('Attach photos or PDFs');
            return { evidenceId: id, storageObjectId: file.storageObjectId };
          });
        }

        const earlier = await tx.message.findMany({
          where: { conversationId, status: { in: ['done', 'stopped'] }, content: { not: '' } },
          orderBy: { createdAt: 'desc' },
          take: HISTORY,
          select: { role: true, content: true },
        });
        const history: AiInputItem[] = earlier.reverse().map(({ role, content }) => ({
          type: 'message',
          role: role as 'user' | 'assistant',
          content: [{ type: 'text', text: content.slice(0, HISTORY_CHARS) }],
        }));

        const at = Date.now();
        const userMessageId = randomUUID();
        const messageId = randomUUID();
        const of = { orgId, conversationId };
        await tx.message.create({ data: { ...of, id: userMessageId, role: 'user', content: text, status: 'done', attachments: files, createdAt: new Date(at) } });
        await tx.message.create({ data: { ...of, id: messageId, role: 'assistant', content: '', status: 'streaming', createdAt: new Date(at + 1) } });
        await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date(at) } });
        return { userMessageId, messageId, history, files };
      });
    } catch (error) {
      // The id is taken by another household's conversation, or by a send running beside this one.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Try again with a new conversation.');
      throw error;
    }
  }

  /** Writes the answer. One that Stop already marked stays `stopped`, without words. */
  private close(principal: Principal, messageId: string, result: Answer) {
    const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const data = { costUsd: result.costUsd, moves: json(result.moves) };
      const { count } = await tx.message.updateMany({
        where: { id: messageId, status: 'streaming' },
        data: { ...data, status: result.status, errorCode: result.errorCode, content: result.content, sources: json(result.sources) },
      });
      if (!count) await tx.message.update({ where: { id: messageId }, data });
      await tx.messageStep.createMany({ data: result.steps.map((step) => ({ ...step, orgId, messageId })) });
      return messageView(await tx.message.findUniqueOrThrow({ where: { id: messageId }, select: MESSAGE_SELECT }));
    });
  }
}
