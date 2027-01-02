# Search

Text and attribute search (`GET /api/search`). It works with AI off.

## The `pg_trgm` extension

The `add_search_entries` migration runs `CREATE EXTENSION IF NOT EXISTS pg_trgm`. Since PostgreSQL 13 it is a trusted extension: a user with `CREATE` on the database may create it. If the deployment's database user may not, the migration fails with `permission denied to create extension "pg_trgm"`. A database administrator then runs once, in the application's database:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

Then mark the failed migration as rolled back (`npm run prisma --workspace=api -- migrate resolve --rolled-back <migration name>`) and migrate again.

## The index

`search_entries` is derived data. Database triggers mark an entry stale in the transaction that changes its source; a search writes up to 200 stale entries before it answers, and the job `search.reindex` the rest. Existing data is indexed by the first search after the upgrade.

To make a household's index again (after a restore that skipped it, or a change to what is indexed), a person with `inventory:write` calls `POST /api/search/rebuild`; the job `search.rebuild` does the work.
