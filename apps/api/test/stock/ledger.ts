// Shared by the ledger suites: calls with an idempotency key, and the check
// that every balance is the sum of its history.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../src/prisma/prisma.service';

export const post = (app: NestFastifyApplication, token: string, command: string, payload: object, key: string = randomUUID()) =>
  app.inject({
    method: 'POST',
    url: `/api/movements/${command}`,
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': key },
    payload,
  });

export interface Balance {
  id: string;
  quantity: number;
  history: number;
  last: number | null;
}

/** Each lot of a household with what it holds, what its lines add up to, and the balance its latest line recorded. */
export function balances(app: NestFastifyApplication, orgId: string): Promise<Balance[]> {
  return app.get(PrismaService).runInOrg(orgId, (tx) =>
    tx.$queryRaw<Balance[]>`
      SELECT l.id, l.quantity::float8 AS quantity, coalesce(sum(x.delta), 0)::float8 AS history,
             (array_agg(x.balance_after::float8 ORDER BY m.occurred_at DESC, x.position DESC))[1] AS last
      FROM stock_lots l
      LEFT JOIN movement_lines x ON x.lot_id = l.id
      LEFT JOIN inventory_movements m ON m.id = x.movement_id
      GROUP BY l.id`,
  );
}
