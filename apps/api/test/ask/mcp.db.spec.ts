// `/api/mcp` on PostgreSQL, called by the SDK's own client with OAuth access
// tokens. Every record and client name is invented.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { OAuthServerSettingsReader, oauthResourceIdentifier, oauthResourceRegistry } from '@marinoscar/platform-api/identity';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';

import { AskToolsService } from '../../src/domain/ask/ask-tools.service';
import { MCP_LEFT_OUT, MCP_REQUESTS_PER_MINUTE, McpService } from '../../src/domain/ask/mcp/mcp.service';
import { call, get, made, picture, system, world } from '../evidence/harness';
import { data } from '../places/households';

const w = world();
const clients: Client[] = [];
const oauthClients: string[] = [];
let url: string;
let garage: string;
let attic: string;
let drill: string;

const ALL = ['inventory:read', 'inventory:write'];
type Answer = Record<string, any>;

beforeAll(async () => {
  jest.spyOn(w.app.get(OAuthServerSettingsReader, { strict: false }), 'isEnabled').mockResolvedValue(true);
  await w.app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(w.app.getHttpServer().address() as { port: number }).port}/api/mcp`;
  const house = (await made(w, w.home, '/properties', { name: 'Hillside house', kind: 'home' })).id;
  garage = (await made(w, w.home, '/places', { propertyId: house, name: 'Garage', kind: 'room' })).id;
  attic = (await made(w, w.home, '/places', { propertyId: house, name: 'Attic', kind: 'room' })).id;
  drill = (await made<{ lotId: string }>(w, w.home, '/inventory/items', { kind: 'stock', name: 'Invented drill', quantity: 1, placeId: garage })).lotId;
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});
afterAll(async () => {
  await system(w).runAsSystem('migration-tooling', (tx) => tx.oAuthClient.deleteMany({ where: { id: { in: oauthClients } } }));
});

/** What consenting leaves behind: a client, a grant for `/api/mcp` and an access token. */
async function token(session: string, scopes: string[]) {
  const me = await get<{ id: string }>(w, session, '/auth/me');
  const resource = oauthResourceIdentifier(w.app.get(ConfigService).get('appUrl'), oauthResourceRegistry.get('mcp')!)!;
  const value = `oat_${randomUUID().replace(/-/g, '')}`;
  const grant = await system(w).runAsSystem('migration-tooling', async (tx) => {
    const { orgId } = await tx.membership.findFirstOrThrow({ where: { userId: me.id } });
    const client = await tx.oAuthClient.create({
      data: { clientId: randomUUID(), kind: 'dynamic', name: 'Invented assistant', redirectUris: [], tokenEndpointAuthMethod: 'none', host: 'assistant.example' },
    });
    oauthClients.push(client.id);
    return tx.oAuthGrant.create({
      data: {
        userId: me.id,
        orgId,
        clientId: client.id,
        resource,
        scopes,
        tokens: {
          create: { kind: 'access', tokenHash: createHash('sha256').update(value).digest('hex'), tokenPrefix: value.slice(0, 8), scopes, expiresAt: new Date(Date.now() + 600_000) },
        },
      },
    });
  });
  return { value, grantId: grant.id, userId: me.id };
}

async function connect(bearer: string, options?: ConstructorParameters<typeof Client>[1]) {
  const client = new Client({ name: 'invented', version: '1.0.0' }, options);
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${bearer}` } } }));
  clients.push(client);
  return client;
}
const use = async (client: Client, name: string, args: object = {}): Promise<Answer> => {
  const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
  return JSON.parse((result.content as Array<{ text: string }>)[0]!.text) as Answer;
};
const names = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name).sort();
const rpc = (bearer: string | null, path = '/api/mcp', headers: Record<string, string> = {}) =>
  w.app.inject({
    method: 'POST',
    url: path,
    headers: { accept: 'application/json, text/event-stream', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  });
const at = async (lotPlace: string) =>
  (await get<{ items: Array<{ id: string }> }>(w, w.home, `/inventory?placeId=${lotPlace}`)).items.length;

it('offers the agent’s tools, less the stated exceptions', async () => {
  const { value, userId } = await token(w.home, ALL);
  const me = await get<{ permissions: string[] }>(w, w.home, '/auth/me');
  const agent = w.app.get(AskToolsService, { strict: false }).available({ userId, permissions: me.permissions } as never);
  expect(await names(await connect(value))).toEqual(agent.map((tool) => tool.name).filter((name) => !(name in MCP_LEFT_OUT)).sort());
});

it('serves the current protocol revision too', async () => {
  const { value } = await token(w.home, ALL);
  const client = await connect(value, { versionNegotiation: { mode: 'auto' } });
  expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28');
  expect((await use(client, 'find_items', { words: 'drill' })).error).toBeUndefined();
});

it('finds, moves at once, and only proposes everything else', async () => {
  const { value, userId } = await token(w.home, ALL);
  const client = await connect(value);
  expect(JSON.stringify(await use(client, 'find_items', { words: 'drill' }))).toContain('Garage');

  // Without the person's words it only proposes.
  expect((await use(client, 'move_item', { item: 'drill', to: 'attic' })).status).toBe('waiting_for_confirmation');
  const moved = await use(client, 'move_item', { item: 'drill', to: 'attic', said: 'I moved the drill to the attic' });
  expect(moved.moved.to).toEqual(['Hillside house', 'Attic']);
  const movement = await system(w).runAsSystem('migration-tooling', (tx) => tx.inventoryMovement.findUniqueOrThrow({ where: { id: moved.moved.movementId } }));
  expect(movement.via).toBe('mcp');

  const proposed = await use(client, 'propose_item', { kind: 'stock', name: 'Invented battery', quantity: 12, placeId: garage });
  expect(proposed.status).toBe('waiting_for_confirmation');
  const [{ id, confirmUrl }] = proposed.proposals;
  expect(confirmUrl).toMatch(new RegExp(`/ask/proposals/${id}$`));
  expect((await use(client, 'find_items', { words: 'battery' })).items ?? []).toEqual([]);
  // The assistant cannot confirm: no tool does, and its token works nowhere else.
  expect((await names(client)).filter((name) => /confirm/.test(name))).toEqual([]);
  const seen = { updatedAt: (await get<{ updatedAt: string }>(w, w.home, `/proposed-changes/${id}`)).updatedAt };
  expect((await call(w, value, 'POST', `/proposed-changes/${id}/confirm`, seen)).statusCode).toBe(403);
  expect((await call(w, w.other, 'POST', `/proposed-changes/${id}/confirm`, seen)).statusCode).toBe(404);
  expect(data<{ status: string }>(await call(w, w.home, 'POST', `/proposed-changes/${id}/confirm`, seen)).status).toBe('confirmed');

  const audit = await system(w).runAsSystem('migration-tooling', (tx) => tx.auditEvent.findMany({ where: { actorUserId: userId, action: 'mcp.tool_call' } }));
  expect(audit.map((row) => row.targetId)).toEqual(expect.arrayContaining(['find_items', 'move_item', 'propose_item']));
  expect(JSON.stringify(audit)).not.toMatch(/drill|battery|Attic/i);
});

it('refuses no token, another resource and another site', async () => {
  const { value } = await token(w.home, ALL);
  expect((await rpc(null)).statusCode).toBe(401);
  expect((await rpc(null)).headers['www-authenticate']).toContain('resource_metadata');
  expect((await rpc('oat_invented')).statusCode).toBe(401);
  expect((await call(w, value, 'GET', '/inventory')).statusCode).toBe(403);
  expect((await rpc(value, '/api/mcp', { origin: 'https://elsewhere.example' })).statusCode).toBe(403);
  // A token whose grant is for something else.
  await system(w).runAsSystem('migration-tooling', (tx) => tx.oAuthGrant.updateMany({ where: { clientId: { in: oauthClients } }, data: { resource: 'https://elsewhere.example/api/mcp' } }));
  expect((await rpc(value)).statusCode).toBe(401);
});

it('hides the write tools from a read-only connection', async () => {
  const client = await connect((await token(w.home, ['inventory:read'])).value);
  const offered = await names(client);
  expect(offered).toContain('find_items');
  expect(offered.filter((name) => /^(move|propose|read_files)/.test(name))).toEqual([]);
  const refused = await client.callTool({ name: 'move_item', arguments: { item: 'drill', to: 'garage' } }).then((result) => result.isError, () => true);
  expect(refused).toBe(true);
  expect(await at(attic)).toBe(1);
});

it('never gives more than the person has', async () => {
  const client = await connect((await token(w.viewer, ALL)).value);
  expect((await names(client)).filter((name) => /^(move|propose|read_files)/.test(name))).toEqual([]);
});

it('sees only its own household', async () => {
  const client = await connect((await token(w.other, ALL)).value);
  expect(JSON.stringify(await use(client, 'find_items', { words: 'drill' }))).not.toContain('Invented drill');
  expect((await use(client, 'move_item', { lotId: drill, toPlaceId: garage })).error).toBeDefined();
  expect(await at(attic)).toBe(1);
});

it('stops at once when disconnected', async () => {
  const { value, grantId } = await token(w.home, ALL);
  expect((await rpc(value)).statusCode).toBe(200);
  expect((await call(w, w.home, 'DELETE', `/oauth/grants/${grantId}`)).statusCode).toBeLessThan(300);
  expect((await rpc(value)).statusCode).toBe(401);
});

it('takes a photo as content, and otherwise answers where to upload one', async () => {
  const client = await connect((await token(w.home, ALL)).value);
  expect((await use(client, 'read_files', {})).uploadUrl).toMatch(/\/capture$/);
  const bytes = await picture(320, 240);
  const answer = await use(client, 'read_files', { files: [{ name: 'shelf.jpg', mimeType: 'image/jpeg', data: bytes.toString('base64') }] });
  expect(answer.error ?? answer.captureId).toBeDefined();
  expect(answer.error).not.toBe('TOOL_FAILED');
});

it('limits how often one person may call', async () => {
  const { value, userId } = await token(w.home, ALL);
  const service = w.app.get(McpService, { strict: false });
  for (let i = 0; i <= MCP_REQUESTS_PER_MINUTE; i += 1) service.limited(userId);
  const res = await rpc(value);
  expect([res.statusCode, Number(res.headers['retry-after']) > 0]).toEqual([429, true]);
});

it('refuses a batch of messages', async () => {
  const { value } = await token(w.home, ALL);
  const message = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
  const res = await w.app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: { accept: 'application/json, text/event-stream', authorization: `Bearer ${value}` },
    payload: [message, { ...message, id: 2 }],
  });
  expect([res.statusCode, res.json().error.code]).toEqual([400, -32600]);
});
