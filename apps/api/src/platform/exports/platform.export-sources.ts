// =============================================================================
// The platform's `org-data` and `user-data` sources, minus the Ask talk
// =============================================================================
//
// `org-data` takes every model of kind `org`, and the Ask models are that. But
// a conversation belongs to one person and only they read it, so an
// administrator's export of the household must not carry it. The person's own
// export does: conversations and proposed changes through the user-owned
// registry, and here the messages and steps under them.
//
// Same ids as the platform's (they are permanent once jobs carry them); the
// platform's own registration is off (`platformSources` in `exports.config.ts`).
// =============================================================================

import {
  datasetNameOf,
  modelTable,
  ORG_DATA_EXPORT_SOURCE,
  orgDataTables,
  USER_DATA_EXPORT_SOURCE,
  userDataTables,
  type ExportContext,
  type ExportSource,
  type ExportTable,
} from '@marinoscar/platform-api/exports';

import { ASK_MODEL_OWNERSHIP } from '../../domain/ask/ask.ownership';

const PRIVATE = new Set(ASK_MODEL_OWNERSHIP.map((each) => datasetNameOf(each.model)));

async function* householdTables(ctx: ExportContext): AsyncGenerator<ExportTable> {
  for await (const table of orgDataTables(ctx)) {
    if (!PRIVATE.has(table.dataset)) yield table;
  }
}

async function* personTables(ctx: ExportContext): AsyncGenerator<ExportTable> {
  yield* userDataTables(ctx);
  const own = { userId: ctx.subjectId };
  for (const [name, where] of [
    ['Message', { conversation: own }],
    ['MessageStep', { message: { conversation: own } }],
  ] as const) {
    const model = ctx.datamodel.models.find((each) => each.name === name);
    if (model) yield modelTable(ctx, { model, where });
  }
}

export const PLATFORM_EXPORT_SOURCES: readonly ExportSource[] = [
  { ...USER_DATA_EXPORT_SOURCE, collect: (ctx) => personTables(ctx) },
  { ...ORG_DATA_EXPORT_SOURCE, collect: (ctx) => householdTables(ctx) },
];
