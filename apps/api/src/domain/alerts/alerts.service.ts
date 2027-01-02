import { Injectable, NotFoundException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { SystemSettingsService } from '@marinoscar/platform-api/settings';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { expiryStage, localTime, stageKey } from './alerts.rules';

export type AlertKind = 'expiring' | 'expired' | 'low';

export interface AlertView {
  id: string;
  kind: AlertKind;
  productId: string;
  lotId: string | null;
  name: string;
  unit: string;
  /** What is held: the lot's amount, or the product's total for `low`. */
  quantity: number;
  keepAtLeast: number | null;
  expiresOn: string | null;
  /** The lot's place, by name; null for `low` or no place. */
  place: string | null;
  openedAt: Date;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/** What was newly found in one run: product names. */
export interface NewAlerts {
  expiring: string[];
  low: string[];
  /** The configured days before expiry. */
  days: number;
}

/** What makes two lots' alerts the same news: a lot that is split gets a new id. */
const newsKey = (productId: string, expiresOn: Date, kind: string, threshold: number) =>
  `${productId}:${day(expiresOn)}:${stageKey(kind, threshold)}`;

const LOT = {
  id: true,
  productId: true,
  quantity: true,
  expiresOn: true,
  place: { select: { name: true, property: { select: { timeZone: true } } } },
  product: { select: { name: true, unit: true, keepAtLeast: true } },
} satisfies Prisma.StockLotSelect;

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SystemSettingsService,
  ) {}

  /** The open alerts nobody dismissed, and that still hold now. */
  async list(principal: Principal): Promise<{ items: AlertView[]; daysBefore: number }> {
    const { daysBefore } = await this.settings.getNamespace('inventoryAlerts');
    return inHousehold(this.prisma, principal, async (tx) => {
      const open = await tx.stockAlert.findMany({
        where: { resolvedAt: null, dismissedAt: null },
        include: { lot: { select: LOT }, product: { select: { name: true, unit: true, keepAtLeast: true, archivedAt: true } } },
        orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { openedAt: 'asc' }, { id: 'asc' }],
      });
      const totals = await this.totals(tx);
      const gone = new Set(await this.closed(tx, open, totals));
      const items = open
        .filter((alert) => !gone.has(alert.id))
        .map((alert): AlertView => {
          const product = alert.lot?.product ?? alert.product!;
          const productId = alert.lot?.productId ?? alert.productId!;
          return {
            id: alert.id,
            kind: alert.kind as AlertKind,
            productId,
            lotId: alert.lotId,
            name: product.name,
            unit: product.unit,
            quantity: alert.lot ? alert.lot.quantity.toNumber() : (totals.get(productId) ?? 0),
            keepAtLeast: product.keepAtLeast?.toNumber() ?? null,
            expiresOn: alert.expiresOn ? day(alert.expiresOn) : null,
            place: alert.lot?.place?.name ?? null,
            openedAt: alert.openedAt,
          };
        });
      return { items, daysBefore };
    });
  }

  /** Hides an alert for everyone in the household. It does not come back. */
  async dismiss(principal: Principal, id: string): Promise<void> {
    await inHousehold(this.prisma, principal, async (tx) => {
      const alert = await tx.stockAlert.findUnique({ where: { id }, select: { dismissedAt: true } });
      if (!alert) throw new NotFoundException('Alert not found');
      if (!alert.dismissedAt) await tx.stockAlert.update({ where: { id }, data: { dismissedAt: new Date() } });
    });
  }

  /**
   * One household's check: closes what no longer applies, and in each time
   * zone where the hour has come and today has not been done, opens what is
   * due. Answers what is new, once.
   */
  async run(orgId: string, now = new Date()): Promise<NewAlerts> {
    const { daysBefore, hour } = await this.settings.getNamespace('inventoryAlerts');
    return this.prisma.runInOrg(orgId, async (tx) => {
      // Before closing anything: the lot that was told about may be the one now empty.
      await this.carry(tx, orgId);
      await this.resolve(tx, now);

      const properties = await tx.property.findMany({ where: { archivedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { timeZone: true } });
      // Things with no place, and what runs low, follow the first property.
      const first = properties[0]?.timeZone ?? 'UTC';
      const due = new Map<string, string>();
      for (const zone of new Set([first, ...properties.map((property) => property.timeZone)])) {
        const local = localTime(now, zone);
        if (local.hour < hour) continue;
        const { count } = await tx.stockAlertRun.createMany({ data: [{ orgId, timeZone: zone, ranOn: new Date(local.date) }], skipDuplicates: true });
        if (count) due.set(zone, local.date);
      }
      if (!due.size) return { expiring: [], low: [], days: daysBefore };

      const found: Prisma.StockAlertCreateManyInput[] = [];
      const names = new Map<string, string>();
      const lots = await tx.stockLot.findMany({
        where: { quantity: { gt: 0 }, expiresOn: { not: null }, product: { archivedAt: null } },
        select: LOT,
        orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }],
      });
      const open = await tx.stockAlert.findMany({ where: { resolvedAt: null }, include: { lot: { select: { productId: true } } } });
      const superseded: string[] = [];
      for (const lot of lots) {
        const today = due.get(lot.place?.property.timeZone ?? first);
        const stage = today && expiryStage(day(lot.expiresOn!), today, daysBefore);
        if (!stage) continue;
        const mine = open.filter((alert) => alert.lotId === lot.id);
        if (mine.some((alert) => stageKey(alert.kind, alert.threshold) === stageKey(stage.kind, stage.threshold))) continue;
        superseded.push(...mine.map((alert) => alert.id));
        const key = newsKey(lot.productId, lot.expiresOn!, stage.kind, stage.threshold);
        const told = open.filter((alert) => alert.lot && newsKey(alert.lot.productId, alert.expiresOn!, alert.kind, alert.threshold) === key);
        if (!told.length) names.set(lot.id, lot.product.name);
        const dismissedAt = told.find((alert) => alert.dismissedAt)?.dismissedAt;
        found.push({ orgId, ...stage, lotId: lot.id, expiresOn: lot.expiresOn, openedAt: now, dismissedAt });
      }
      if (due.has(first)) {
        const totals = await this.totals(tx);
        const kept = await tx.product.findMany({ where: { archivedAt: null, keepAtLeast: { gt: 0 } }, select: { id: true, name: true, keepAtLeast: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
        for (const product of kept) {
          if ((totals.get(product.id) ?? 0) >= product.keepAtLeast!.toNumber()) continue;
          if (open.some((alert) => alert.productId === product.id)) continue;
          names.set(product.id, product.name);
          found.push({ orgId, kind: 'low', threshold: 0, productId: product.id, openedAt: now });
        }
      }
      if (superseded.length) await tx.stockAlert.updateMany({ where: { id: { in: superseded } }, data: { resolvedAt: now } });
      // A run beside this one may have opened the same: the unique index keeps one, and only the winner tells.
      const made = await tx.stockAlert.createManyAndReturn({ data: found, skipDuplicates: true, select: { kind: true, lotId: true, productId: true } });
      const named = (low: boolean) => [...new Set(made.filter((alert) => (alert.kind === 'low') === low).flatMap((alert) => names.get(alert.lotId ?? alert.productId!) ?? []))];
      return { expiring: named(false), low: named(true), days: daysBefore };
    });
  }

  /**
   * Gives a lot without an alert the one already open for the same product and
   * date (the latest stage), dismissed if that was. Nobody is told again.
   */
  private async carry(tx: Prisma.TransactionClient, orgId: string): Promise<void> {
    const open = await tx.stockAlert.findMany({
      where: { resolvedAt: null, lotId: { not: null } },
      include: { lot: { select: { productId: true } } },
    });
    if (!open.length) return;
    const covered = new Set(open.map((alert) => alert.lotId));
    const lots = await tx.stockLot.findMany({
      where: { quantity: { gt: 0 }, expiresOn: { not: null }, productId: { in: open.map((alert) => alert.lot!.productId) }, product: { archivedAt: null } },
      select: { id: true, productId: true, expiresOn: true },
    });
    const copies = lots.flatMap(({ id, productId, expiresOn }): Prisma.StockAlertCreateManyInput[] => {
      if (covered.has(id)) return [];
      const same = open
        .filter((alert) => alert.lot!.productId === productId && alert.expiresOn!.getTime() === expiresOn!.getTime())
        .sort((a, b) => Math.sign(a.threshold) - Math.sign(b.threshold));
      if (!same.length) return [];
      const { kind, threshold, openedAt } = same[0]!;
      const dismissedAt = same.find((alert) => alert.dismissedAt && stageKey(alert.kind, alert.threshold) === stageKey(kind, threshold))?.dismissedAt;
      return [{ orgId, kind, threshold, lotId: id, expiresOn, openedAt, dismissedAt }];
    });
    await tx.stockAlert.createMany({ data: copies, skipDuplicates: true });
  }

  private async resolve(tx: Prisma.TransactionClient, now: Date): Promise<void> {
    const open = await tx.stockAlert.findMany({
      where: { resolvedAt: null },
      include: { lot: { select: LOT }, product: { select: { keepAtLeast: true, archivedAt: true } } },
    });
    const ids = await this.closed(tx, open, await this.totals(tx));
    if (ids.length) await tx.stockAlert.updateMany({ where: { id: { in: ids } }, data: { resolvedAt: now } });
  }

  /** The open alerts that no longer apply: used up, restocked, archived or the date changed. */
  private async closed(
    tx: Prisma.TransactionClient,
    open: Array<{
      id: string;
      expiresOn: Date | null;
      productId: string | null;
      lot: { productId: string; quantity: Prisma.Decimal; expiresOn: Date | null } | null;
      product: { keepAtLeast: Prisma.Decimal | null; archivedAt: Date | null } | null;
    }>,
    totals: Map<string, number>,
  ): Promise<string[]> {
    const archived = new Set(
      (await tx.product.findMany({ where: { archivedAt: { not: null }, id: { in: open.flatMap((alert) => alert.lot?.productId ?? []) } }, select: { id: true } })).map((p) => p.id),
    );
    return open
      .filter(({ lot, product, productId, expiresOn }) => {
        if (lot) return lot.quantity.toNumber() <= 0 || lot.expiresOn?.getTime() !== expiresOn?.getTime() || archived.has(lot.productId);
        return !product || product.archivedAt !== null || (totals.get(productId!) ?? 0) >= (product.keepAtLeast?.toNumber() ?? 0);
      })
      .map((alert) => alert.id);
  }

  private async totals(tx: Prisma.TransactionClient): Promise<Map<string, number>> {
    const sums = await tx.stockLot.groupBy({ by: ['productId'], _sum: { quantity: true } });
    return new Map(sums.map((sum) => [sum.productId, sum._sum.quantity?.toNumber() ?? 0]));
  }
}
