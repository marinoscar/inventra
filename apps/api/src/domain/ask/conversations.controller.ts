import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Logger, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';
import type { FastifyReply } from 'fastify';

import { openAskStream } from './ask-sse';
import { ASK_PERMISSIONS } from './ask.permissions';
import { ListConversationsDto, SendMessageDto } from './ask.schemas';
import { ConversationsService } from './conversations.service';

const ASK = { permissions: [ASK_PERMISSIONS.ASK_USE.id] };

@ApiTags('Ask')
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  @Auth(ASK)
  @ApiOperation({ summary: 'Your conversations, newest first' })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListConversationsDto) {
    return this.conversations.list(principal, query);
  }

  @Get(':id')
  @Auth(ASK)
  @ApiOperation({ summary: 'One of your conversations, with its messages' })
  get(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.get(principal, id);
  }

  @Delete(':id')
  @Auth(ASK)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete one of your conversations' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.remove(principal, id);
  }

  @Post(':id/messages')
  @Auth(ASK)
  @HttpCode(HttpStatus.OK)
  @ApiProduces('text/event-stream')
  @ApiOperation({
    summary: 'Send a message and stream the answer',
    description:
      'The id is yours to choose for a new conversation. Frames (`event:` and `data:` JSON): `start` {conversationId, userMessageId, messageId}, ' +
      '`step` {index, tool, label, durationMs, outcome}, `proposal` {id, status, changes, expiresAt}, `delta` {text}, `error` {code, message}, `done` {message}, last. ' +
      '403 AI_DISABLED, before any frame, when AI is off.',
  })
  async send(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SendMessageDto,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const stream = openAskStream(reply);
    try {
      await this.conversations.send(principal, id, body, stream);
    } catch (error) {
      if (!stream.opened) throw error;
      new Logger(ConversationsController.name).error(error instanceof Error ? error.name : 'Unknown failure');
      stream.emit('error', { code: 'ASK_FAILED', message: 'That could not be answered.' });
    } finally {
      stream.close();
    }
  }
}

@ApiTags('Ask')
@Controller('messages')
export class MessagesController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post(':id/stop')
  @Auth(ASK)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Stop an answer being written' })
  stop(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.stop(principal, id);
  }
}
