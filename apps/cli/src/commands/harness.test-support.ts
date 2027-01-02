/** Runs a command of the composed CLI against an invented household. */
import { createCli } from '@marinoscar/platform-cli';
import { resetCliForTests } from '@marinoscar/platform-cli/testing';
import { vi } from 'vitest';

import { APP_CLI_OPTIONS } from '../app.js';

export const CABIN = '00000000-0000-4000-8000-000000000001';
export const ROOM = '00000000-0000-4000-8000-000000000002';
export const DRAWER = '00000000-0000-4000-8000-000000000003';
export const PRODUCT = '00000000-0000-4000-8000-000000000004';
export const LOT = '00000000-0000-4000-8000-000000000005';
export const OTHER = '00000000-0000-4000-8000-000000000006';
export const MOVEMENT = '00000000-0000-4000-8000-000000000007';

const ref = { id: DRAWER, propertyId: CABIN, propertyName: 'Lake cabin', path: ['Utility room', 'Drawer 2'] };
export const lot = { id: LOT, productId: PRODUCT, placeId: DRAWER, quantity: 6, place: ref };
export const row = (over: Record<string, unknown> = {}) => ({
  productId: PRODUCT,
  assetId: null,
  name: 'AA batteries',
  totalQuantity: 6,
  unit: 'each',
  places: [{ id: DRAWER, path: ['Lake cabin', 'Utility room', 'Drawer 2'], quantity: 6 }],
  unplacedQuantity: 0,
  ...over,
});
export const twoRows = [row(), row({ productId: OTHER })];
const page = (items: unknown[]) => ({ items, total: items.length });
const place = (id: string, path: string[]) => ({ id, name: path.at(-1), kind: 'room', depth: path.length, path, contents: { lots: 1, assets: 0 } });

type Answer = unknown | { status: number; code: string; message: string };
export type Routes = Record<string, Answer>;

const defaults: Routes = {
  'GET /properties': page([{ id: CABIN, name: 'Lake cabin', kind: 'cabin' }]),
  [`GET /properties/${CABIN}/places`]: [place(DRAWER, ['Utility room', 'Drawer 2']), place(ROOM, ['Utility room'])],
  'GET /inventory': page([row()]),
  'GET /search': page([row()]),
  'GET /products': page([]),
  [`GET /products/${PRODUCT}`]: { id: PRODUCT, name: 'AA batteries', unit: 'each', totalQuantity: 6, lots: [lot] },
};

export const movement = (over: Record<string, unknown> = {}) => ({
  movement: { id: MOVEMENT, quantity: 2, lines: [] },
  lots: [{ ...lot, quantity: 4 }],
  total: 4,
  ...over,
});

export interface Call {
  route: string;
  body: unknown;
  key: string | null;
}

export async function cli(argv: string[], routes: Routes = {}, { signedIn = true } = {}) {
  const calls: Call[] = [];
  const answers = { ...defaults, ...routes };
  vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${new URL(url).pathname.replace(/^\/api/, '')}`;
    calls.push({ route, body: init.body ? JSON.parse(init.body as string) : undefined, key: new Headers(init.headers).get('idempotency-key') });
    const archived = new URL(url).searchParams.get('archived') === 'true';
    const q = new URL(url).searchParams.get('q');
    const answer = (q !== null && `${route}?q=${q}` in answers ? answers[`${route}?q=${q}`] : archived ? answers[`${route}?archived=true`] ?? page([]) : answers[route]) as { status?: number; code?: string; message?: string } | undefined;
    const status = answer === undefined ? 404 : (answer.status ?? 200);
    const body = status === 200 ? { data: answer } : { statusCode: status, code: answer?.code ?? 'NOT_FOUND', message: answer?.message ?? 'Not found' };
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubEnv('HOME', '/nonexistent');
  vi.stubEnv('INVENTRA_SERVER_URL', 'http://inventra.example.test');
  vi.stubEnv('INVENTRA_TOKEN', signedIn ? 'pat_example' : '');
  vi.stubEnv('INVENTRA_NO_UPDATE_CHECK', '1');
  let stdout = '';
  let stderr = '';
  const spies = [
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => ((stdout += String(chunk)), true)),
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => ((stderr += String(chunk)), true)),
  ];
  try {
    resetCliForTests();
    const code = await createCli(APP_CLI_OPTIONS).run(argv);
    return { code, stdout, stderr, calls, json: () => JSON.parse(stdout) as Record<string, any> };
  } finally {
    spies.forEach((spy) => spy.mockRestore());
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
}

export const refusal = (code: string, status = 409) => ({ status, code, message: `Refused: ${code}` });
