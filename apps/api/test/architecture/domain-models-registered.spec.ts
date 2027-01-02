// A household can take all its data with it: every model of the app's domain
// fragments has an ownership entry of kind `org`, and so appears, with all its
// columns, in the platform's organization export. A new table that is not
// registered fails here, by name.
import { modelOwnershipRegistry, userOwnedModelRegistry } from '@marinoscar/platform-api/core';
import { ORG_DATA_EXPORT_SOURCE, type ExportContext, type ExportTable } from '@marinoscar/platform-api/exports';
import { Prisma } from '@prisma/client';

// Fills the registries: the platform's entries, then the app's.
import '../../src/platform/registrations';
import { domainModels, modelsIn, type DomainModel } from './domain-models';

/** Columns the platform never exports, by its redaction rule. Each is argued. */
const NOT_EXPORTED = [
  'InventoryMovement.requestHash', // A hash of the command, to answer a repeated key: not household data.
  'CaptureAccept.requestHash', // The same, for an accept.
  'SearchEntry.partsHash', // Derived from the entry's own exported fields.
  'SearchVector.contentHash', // The same.
  'SearchVector.vector', // Derived numbers, made again from the exported words.
];

const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/** The datasets the organization export holds, with their column keys. Reads no row. */
async function exportedTables(): Promise<Map<string, Set<string>>> {
  const delegate = { findMany: async () => [] };
  const ctx = {
    subjectId: '00000000-0000-4000-8000-000000000000',
    datamodel: Prisma.dmmf.datamodel,
    pageSize: 1,
    db: new Proxy({}, { get: () => delegate }),
  } as unknown as ExportContext;
  const tables = new Map<string, Set<string>>();
  for await (const table of ORG_DATA_EXPORT_SOURCE.collect(ctx, {} as never) as AsyncIterable<ExportTable>) {
    tables.set(table.dataset, new Set(table.columns.map((column) => column.key)));
  }
  return tables;
}

/** What is wrong with these models, each line naming its table. */
async function problems(models: DomainModel[]): Promise<string[]> {
  const tables = await exportedTables();
  return models.flatMap(({ name, table }) => {
    const ownership = modelOwnershipRegistry.get(name);
    if (!ownership) return [`${table} (${name}): no ownership entry in its context's *.ownership.ts`];
    if (ownership.kind !== 'org') return [`${table} (${name}): kind "${ownership.kind}", a household table is "org"`];
    if (userOwnedModelRegistry.get(name)?.export === 'exclude') return [`${table} (${name}): excluded from exports`];
    const columns = tables.get(snake(name));
    if (!columns) return [`${table} (${name}): not in the organization export`];
    const model = Prisma.dmmf.datamodel.models.find((candidate) => candidate.name === name)!;
    return model.fields
      .filter((field) => field.kind !== 'object' && !columns.has(field.name) && !NOT_EXPORTED.includes(`${name}.${field.name}`))
      .map((field) => `${table} (${name}): column ${field.name} is not exported`);
  });
}

describe('domain models', () => {
  it('are all registered and in the organization export, column by column', async () => {
    const models = domainModels();
    expect(models.map((model) => model.name)).toEqual(expect.arrayContaining(['Property', 'StockLot', 'MovementLine', 'Evidence', 'Proposal']));
    expect(await problems(models)).toEqual([]);
  });

  it('name the table that was added without being registered', async () => {
    const added = modelsIn('model Reservation {\n  id String @id\n  @@map("reservations")\n}\n');
    expect(await problems(added)).toEqual([expect.stringContaining('reservations (Reservation): no ownership entry')]);
  });
});
