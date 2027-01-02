import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { propertyNotFound } from './places.errors';
import type { CreatePropertyDto, ListPropertiesQueryDto, UpdatePropertyDto } from './places.schemas';
import { householdOf } from './places.scope';

const SELECT = {
  id: true,
  name: true,
  kind: true,
  timeZone: true,
  sortOrder: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { places: { where: { archivedAt: null } } } },
} satisfies Prisma.PropertySelect;

function view({ _count, ...property }: Prisma.PropertyGetPayload<{ select: typeof SELECT }>) {
  return { ...property, placeCount: _count.places };
}

export type PropertyView = ReturnType<typeof view>;

/** The sites a household manages. */
@Injectable()
export class PropertiesService {
  constructor(private readonly prisma: PrismaService) {}

  private run<R>(principal: Principal, fn: (tx: Prisma.TransactionClient, orgId: string) => Promise<R>): Promise<R> {
    const orgId = householdOf(principal);
    return this.prisma.runInOrg(orgId, (tx) => fn(tx, orgId), { userId: principal.userId });
  }

  list(principal: Principal, query: Pick<ListPropertiesQueryDto, 'archived' | 'page' | 'pageSize'>) {
    const { archived, page, pageSize } = query;
    return this.run(principal, async (tx) => {
      const where: Prisma.PropertyWhereInput = { archivedAt: archived ? { not: null } : null };
      const total = await tx.property.count({ where });
      const rows = await tx.property.findMany({
        where,
        select: SELECT,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items: rows.map(view), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  create(principal: Principal, input: CreatePropertyDto, outer?: Prisma.TransactionClient) {
    const work = async (tx: Prisma.TransactionClient, orgId: string) => {
      const row = await tx.property.create({
        data: { orgId, createdByUserId: principal.userId, name: input.name, kind: input.kind, timeZone: input.timeZone },
        select: SELECT,
      });
      return view(row);
    };
    return outer ? work(outer, householdOf(principal)) : this.run(principal, work);
  }

  update(principal: Principal, id: string, patch: UpdatePropertyDto) {
    return this.write(principal, id, patch);
  }

  /** Archiving hides a property and keeps everything in it. Doing it twice keeps the first date. */
  setArchived(principal: Principal, id: string, archived: boolean) {
    return this.run(principal, async (tx) => {
      await tx.property.updateMany({
        where: { id, archivedAt: archived ? null : { not: null } },
        data: { archivedAt: archived ? new Date() : null },
      });
      const row = await tx.property.findUnique({ where: { id }, select: SELECT });
      if (!row) throw propertyNotFound();
      return view(row);
    });
  }

  private write(principal: Principal, id: string, data: Prisma.PropertyUpdateManyMutationInput) {
    return this.run(principal, async (tx) => {
      const { count } = await tx.property.updateMany({ where: { id }, data });
      if (count === 0) throw propertyNotFound();
      return view(await tx.property.findUniqueOrThrow({ where: { id }, select: SELECT }));
    });
  }
}
