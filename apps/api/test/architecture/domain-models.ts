// The app's domain models, read from its own Prisma fragments, so that a test
// over "every domain table" covers a new one without being edited.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FRAGMENTS = join(__dirname, '..', '..', 'prisma', 'fragments');
/** The platform's sample features: user-owned and shared records, not household ones. */
const SAMPLES = ['notes.prisma', 'documents.prisma'];

export interface DomainModel {
  name: string;
  table: string;
}

export function modelsIn(schema: string): DomainModel[] {
  return [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map(([, name, body]) => ({
    name: name!,
    table: /@@map\("([^"]+)"\)/.exec(body!)?.[1] ?? name!,
  }));
}

export function domainModels(): DomainModel[] {
  return readdirSync(FRAGMENTS)
    .filter((file) => file.endsWith('.prisma') && !SAMPLES.includes(file))
    .flatMap((file) => modelsIn(readFileSync(join(FRAGMENTS, file), 'utf8')));
}
