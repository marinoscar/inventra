// Only `MovementsService` writes a lot's `quantity`: a balance that changes any
// other way has no movement to explain it.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import * as ts from 'typescript';

const SRC = join(__dirname, '..', '..', 'src');
const OWNER = 'domain/stock/movements.service.ts';

const WRITES = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn', 'upsert']);
const RAW_WRITE = /\b(UPDATE\s+"?stock_lots"?\s+SET[^;`]*\bquantity\b|INSERT\s+INTO\s+"?stock_lots"?\b)/i;

/** True when a `data` value could set `quantity`: it names it, or is not written out where it can be read. */
function mayWriteQuantity(value: ts.Expression): boolean {
  if (ts.isArrayLiteralExpression(value)) return value.elements.some(mayWriteQuantity);
  if (!ts.isObjectLiteralExpression(value)) return true;
  return value.properties.some((property) => ts.isSpreadAssignment(property) || property.name.getText() === 'quantity');
}

/** The places in `source` that write a lot's quantity. */
function quantityWrites(source: string): string[] {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name, expression } = node.expression;
      if (WRITES.has(name.text) && ts.isPropertyAccessExpression(expression) && expression.name.text === 'stockLot') {
        const [args] = node.arguments;
        const data =
          args && ts.isObjectLiteralExpression(args)
            ? args.properties.filter((property) => ['data', 'create', 'update'].includes(property.name?.getText() ?? ''))
            : [];
        const writes =
          !args || !ts.isObjectLiteralExpression(args) || data.some((property) => !ts.isPropertyAssignment(property) || mayWriteQuantity(property.initializer));
        if (writes) found.push(`stockLot.${name.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (RAW_WRITE.test(source)) found.push('raw SQL on stock_lots');
  return found;
}

describe("writes to a lot's quantity", () => {
  const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => [relative(SRC, join(SRC, name)).split(sep).join('/'), readFileSync(join(SRC, name), 'utf8')] as const);

  it('are made by movements.service.ts alone', () => {
    const writers = sources.filter(([, source]) => quantityWrites(source).length > 0).map(([name]) => name);
    expect(writers).toEqual([OWNER]);
  });

  it('are found however they are written', () => {
    for (const source of [
      'tx.stockLot.update({ where: { id }, data: { quantity: 1 } })',
      'tx.stockLot.create({ data: { orgId, quantity } })',
      'tx.stockLot.updateMany({ where, data: patch })',
      'tx.stockLot.update({ where, data: { ...patch } })',
      'tx.stockLot.upsert({ where, create: { quantity: 1 }, update: {} })',
      'tx.$executeRaw`UPDATE stock_lots SET quantity = 0`',
    ]) {
      expect([source, quantityWrites(source).length > 0]).toEqual([source, true]);
    }
    expect(quantityWrites('tx.stockLot.updateMany({ where: { quantity: 0 }, data: { placeId: null } })')).toEqual([]);
    expect(quantityWrites('tx.stockLot.findMany({ where: { quantity: { gt: 0 } } })')).toEqual([]);
  });
});
