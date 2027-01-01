import { Module } from '@nestjs/common';

/**
 * Answers questions from the household's records and proposes changes.
 *
 * Owns:
 * - Conversation: one person's messages in one household.
 * - Proposed change: a command waiting for confirmation.
 *
 * Rules:
 * - Tools call the same services as the API, as the signed-in person. There is no SQL tool.
 * - Quantities and places in an answer come from a tool result.
 * - A person confirms every change except a clear move they asked for, which can be undone.
 * - The MCP server offers the same tools under the same rules.
 * - Success is reported only after the command commits.
 *
 * Status: skeleton, no routes or tables yet. Built by E07, issue #8.
 */
@Module({})
export class AskModule {}
