// Two households with their members, for the places suites. They run in
// multi-organization mode: set TENANCY_MODE=multi before the app is created.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

import { PrismaSystemService } from '../../src/prisma/prisma-system.service';

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';

export const call = (app: NestFastifyApplication, token: string, method: Method, url: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
export const data = <T = unknown,>(res: { json: () => unknown }): T => (res.json() as { data: T }).data;

export interface Households {
  /** The two organizations: ours, then theirs. */
  orgIds: [string, string];
  /** A contributor and a viewer of ours, and a contributor of theirs. */
  home: string;
  viewer: string;
  other: string;
  /** Deletes both households, which takes their properties and places with them. */
  remove(): Promise<void>;
}

export async function createHouseholds(app: NestFastifyApplication): Promise<Households> {
  const system = app.get(PrismaSystemService);
  const run = `${Date.now()}-${process.pid}`;
  const userIds: string[] = [];

  const household = async (name: string): Promise<string> => {
    const org = await system.runAsSystem('migration-tooling', (tx) =>
      tx.organization.create({ data: { name: `${name} ${run}`, slug: `${name}-${run}` } }),
    );
    return org.id;
  };

  /** A person who is a member of one household, signed in. */
  const member = async (orgId: string, label: string, roleName: 'contributor' | 'viewer'): Promise<string> => {
    const email = `${label}-${run}@example.test`;
    await system.runAsSystem('migration-tooling', async (tx) => {
      const role = await tx.role.findUniqueOrThrow({ where: { name: roleName } });
      const user = await tx.user.create({ data: { email, displayName: label, userSettings: { create: { value: {} } } } });
      await tx.membership.create({ data: { orgId, userId: user.id, roleId: role.id } });
      userIds.push(user.id);
    });
    const res = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email, role: roleName } });
    expect(res.statusCode).toBe(302);
    return new URL(String(res.headers.location)).searchParams.get('token') as string;
  };

  const orgIds: [string, string] = [await household('ours'), await household('theirs')];
  return {
    orgIds,
    home: await member(orgIds[0], 'owner', 'contributor'),
    viewer: await member(orgIds[0], 'viewer', 'viewer'),
    other: await member(orgIds[1], 'neighbour', 'contributor'),
    remove: async () => {
      await system.runAsSystem('migration-tooling', async (tx) => {
        await tx.organization.deleteMany({ where: { id: { in: orgIds } } });
        await tx.user.deleteMany({ where: { id: { in: userIds } } });
      });
    },
  };
}
