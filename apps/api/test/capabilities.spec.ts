// The capability parity registry (packages/shared/capabilities.json) against the
// app's own OpenAPI document: every route of a domain context is listed, every
// listed route exists, every tool named is a real one and every gap has a reason.
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import capabilities from '../../../packages/shared/capabilities.json';
import { AppModule } from '../src/app.module';
import { MCP_LEFT_OUT } from '../src/domain/ask/mcp/mcp.service';
import { buildTools, type ToolDeps } from '../src/domain/ask/tools';
import { AlertsModule } from '../src/domain/alerts/alerts.module';
import { AskModule } from '../src/domain/ask/ask.module';
import { CaptureModule } from '../src/domain/capture/capture.module';
import { CatalogModule } from '../src/domain/catalog/catalog.module';
import { EvidenceModule } from '../src/domain/evidence/evidence.module';
import { PlacesModule } from '../src/domain/places/places.module';
import { SearchModule } from '../src/domain/search/search.module';
import { StockModule } from '../src/domain/stock/stock.module';

const DOMAIN = [AlertsModule, AskModule, CaptureModule, CatalogModule, EvidenceModule, PlacesModule, SearchModule, StockModule];
const SURFACES = ['web', 'phone', 'cli', 'ask', 'mcp'] as const;
const listed = new Set(capabilities.flatMap((each) => each.api));
const routes = new Set<string>();
let app: NestFastifyApplication;

beforeAll(async () => {
  // Compiled, not started: no database is needed to read the routes.
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.setGlobalPrefix('api');
  const document = SwaggerModule.createDocument(app, new DocumentBuilder().build(), { include: DOMAIN });
  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of Object.keys(item)) routes.add(`${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`);
  }
});

describe('the capability registry', () => {
  it('lists every route of a domain context', () => {
    expect(routes.size).toBeGreaterThan(50);
    expect([...routes].filter((route) => !listed.has(route))).toEqual([]);
  });

  it('lists only routes that exist', () => {
    expect([...listed].filter((route) => !routes.has(route))).toEqual([]);
  });

  it('has unique ids, every surface, and a reason for every gap', () => {
    expect(new Set(capabilities.map((each) => each.id)).size).toBe(capabilities.length);
    for (const each of capabilities) {
      for (const surface of SURFACES) {
        const value = each[surface] as string | { gap?: string } | undefined;
        const reason = typeof value === 'string' ? value : value?.gap;
        expect(`${each.id}.${surface}: ${reason?.trim() ? 'ok' : 'empty'}`).toBe(`${each.id}.${surface}: ok`);
      }
    }
  });

  it('names only tools Ask and MCP really have', () => {
    const tools = buildTools({} as ToolDeps).map((tool) => tool.name);
    const offered = { ask: tools, mcp: tools.filter((name) => !(name in MCP_LEFT_OUT)) };
    for (const surface of ['ask', 'mcp'] as const) {
      const named = capabilities.flatMap((each) => (typeof each[surface] === 'string' ? [each[surface]] : []));
      expect(named.filter((name) => !offered[surface].includes(name as string))).toEqual([]);
    }
  });
});
