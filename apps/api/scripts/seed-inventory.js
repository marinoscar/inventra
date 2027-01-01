#!/usr/bin/env node
// LOCAL USE ONLY: puts 1,000 invented things into a household, to see and time
// the Inventory list. 700 rows of stock and 300 assets, in one invented property.
//
//   npm run seed:inventory --workspace=api            # the default household
//   npm run seed:inventory --workspace=api -- <orgId>
//
// It reads the POSTGRES_* variables the API reads, refuses a database that is
// not on this machine or in the development stack, and runs once per household.
const { randomInt, randomUUID } = require('node:crypto');
const { buildDatabaseUrl } = require('@marinoscar/platform-api/core');
const { Client } = require('pg');

const PROPERTY = 'Sample seed house';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', 'db'];
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

const THINGS = ['AA batteries', 'LED bulb', 'Wood screws', 'Air filter', 'Paint roller', 'Sandpaper', 'Zip ties', 'Fuse', 'Washer', 'Tape'];
const TOOLS = ['Drill', 'Lantern', 'Ladder', 'Heater', 'Fan', 'Saw', 'Router', 'Vacuum', 'Stool', 'Monitor'];
const ROOMS = ['Garage', 'Utility room', 'Office', 'Pantry', 'Attic'];

const pick = (list, n) => list[n % list.length];
const code = () => Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** One INSERT for many rows. Table and column names are this script's own, never input. */
async function insert(client, table, rows) {
  const columns = Object.keys(rows[0]);
  const values = [];
  const tuples = rows.map((row) => `(${columns.map((column) => `$${values.push(row[column])}`).join(', ')}, now())`);
  await client.query(`INSERT INTO ${table} (${columns.join(', ')}, updated_at) VALUES ${tuples.join(', ')}`, values);
}

async function main() {
  const url = process.env.DATABASE_URL || buildDatabaseUrl(process.env);
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (process.env.NODE_ENV === 'production' || !LOCAL_HOSTS.includes(host)) {
    throw new Error(`This script is for a local database only (NODE_ENV is not production, host one of ${LOCAL_HOSTS.join(', ')}).`);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN');
    const orgId = process.argv[2] ?? (await client.query('SELECT id FROM organizations WHERE is_default')).rows[0]?.id;
    if (!orgId) throw new Error('No default household: run `npm run prisma:seed --workspace=api` first.');
    // Row-level security: everything below is written as this household.
    await client.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    const seeded = await client.query('SELECT 1 FROM properties WHERE org_id = $1 AND name = $2', [orgId, PROPERTY]);
    if (seeded.rowCount) throw new Error(`This household already has "${PROPERTY}".`);

    const propertyId = randomUUID();
    await insert(client, 'properties', [{ id: propertyId, org_id: orgId, name: PROPERTY, kind: 'home' }]);
    const place = (name, parentId, kind) => ({
      id: randomUUID(),
      org_id: orgId,
      property_id: propertyId,
      parent_id: parentId,
      name,
      kind,
      label_code: code(),
    });
    const rooms = ROOMS.map((name) => place(name, null, 'room'));
    const shelves = rooms.flatMap((room) => [1, 2, 3, 4].map((n) => place(`Shelf ${n}`, room.id, 'shelf')));
    await insert(client, 'places', rooms);
    await insert(client, 'places', shelves);

    const products = [];
    const lots = [];
    const assets = [];
    for (let n = 0; n < 1000; n += 1) {
      const stock = n < 700;
      const id = randomUUID();
      products.push({
        id,
        org_id: orgId,
        name: `${pick(stock ? THINGS : TOOLS, n)} ${String(n + 1).padStart(4, '0')}`,
        category_id: stock ? 'general' : 'tools',
        category_version: 1,
        keep_at_least: stock && n % 7 === 0 ? 10 : null,
      });
      const placeId = n % 11 === 0 ? null : pick(shelves, n).id;
      const confirmed = n % 3 === 0 ? null : new Date(Date.now() - (n % 200) * 86_400_000);
      if (!stock) {
        assets.push({ id: randomUUID(), org_id: orgId, product_id: id, place_id: placeId, last_confirmed_at: confirmed });
        continue;
      }
      // Every third product is in two places.
      for (let l = 0; l < (n % 3 === 0 ? 2 : 1); l += 1) {
        lots.push({
          id: randomUUID(),
          org_id: orgId,
          product_id: id,
          place_id: l === 0 ? placeId : pick(shelves, n + 7).id,
          quantity: 1 + (n % 12),
          expires_on: n % 13 === 0 ? day((n % 120) - 20) : null,
          last_confirmed_at: confirmed,
        });
      }
    }
    await insert(client, 'products', products);
    await insert(client, 'stock_lots', lots);
    await insert(client, 'assets', assets);
    // A balance is explained by its history: each seeded lot gets the movement that brought it in.
    const lotIds = lots.map((lot) => lot.id);
    await client.query(
      `INSERT INTO inventory_movements (id, org_id, kind, note, via, idempotency_key, request_hash, occurred_at)
       SELECT gen_random_uuid(), org_id, 'receive', 'Opening balance', 'web', 'opening:' || id, 'opening', created_at
       FROM stock_lots WHERE id = ANY($1::uuid[])`,
      [lotIds],
    );
    await client.query(
      `INSERT INTO movement_lines (id, org_id, movement_id, position, lot_id, delta, to_place_id, balance_after)
       SELECT gen_random_uuid(), l.org_id, m.id, 0, l.id, l.quantity, l.place_id, l.quantity
       FROM stock_lots l
       JOIN inventory_movements m ON m.org_id = l.org_id AND m.idempotency_key = 'opening:' || l.id
       WHERE l.id = ANY($1::uuid[])`,
      [lotIds],
    );
    await client.query('COMMIT');
    console.log(`Added 700 rows of stock (${lots.length} lots) and ${assets.length} assets to household ${orgId}.`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
