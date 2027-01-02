# Search

Text and attribute search (`GET /api/search`). It works with AI off. Meaning (`?meaning=true`) and picture search (`POST /api/search/photo`) need AI.

## Turning on meaning and pictures

Under Admin, AI: switch AI on, enable OpenAI, and enable the model `text-embedding-3-small` (embeddings) and a vision model that answers structured output, such as `gpt-6-luna`. Each person needs a key that reaches them (their own, the household's or the deployment's). The AI features are `search_embed`, `search_parse` and `search_photo`. Without them, search answers with words and facts and says so in one line.

## Vectors

`search_vectors` holds up to three vectors per entry (`what`, `use`, `looks`), 512 numbers each ([ADR 0005](../adr/0005-vector-index.md)). The job `search.embed` makes them, for texts that changed only, as the person whose search or rebuild asked. Changing the model in `domain/search/vectors.ts` makes new vectors in the background; the old ones serve until the new set is complete.

A search photo is removed an hour after the search (`search.photo.discard`), unless the item was added from it. "Not this one" (`POST /api/search/reject`) only counts, in `search_entries.rejected_count`.

## Cost and time

Measured on 2027-01-02 with invented items and drawings:

| What | Measured | For 1,000 items |
|---|---|---|
| Embedding | 219 tokens for 36 short texts | about 20,000 to 70,000 tokens, once; then only what changes |
| Splitting a sentence (`gpt-6-luna`, low effort) | about 240 in, 100 out, 0.7 to 1.1 s | per sentence, kept 10 minutes |
| A picture search (describe, then compare 12) | about 5,100 in, 440 out, 5 s | about $0.73 per 1,000 searches at the listed `gpt-6-luna` price |

The price list has no price for `text-embedding-3-small`: the provider's price page could not be reached to check one, so its cost is shown as unknown. At the commonly listed $0.02 per million tokens, indexing 1,000 items would be well under one cent.

Something is listed as near from a similarity of 0.3. It is called a best match by meaning alone only from 0.6: below that it is under "Also related". How well search does, and how to measure it again, is in [evals/search](../../evals/search/README.md).

## The `pg_trgm` extension

The `add_search_entries` migration runs `CREATE EXTENSION IF NOT EXISTS pg_trgm`. Since PostgreSQL 13 it is a trusted extension: a user with `CREATE` on the database may create it. If the deployment's database user may not, the migration fails with `permission denied to create extension "pg_trgm"`. A database administrator then runs once, in the application's database:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

Then mark the failed migration as rolled back (`npm run prisma --workspace=api -- migrate resolve --rolled-back <migration name>`) and migrate again.

## The index

`search_entries` is derived data. Database triggers mark an entry stale in the transaction that changes its source; a search writes up to 200 stale entries before it answers, and the job `search.reindex` the rest. Existing data is indexed by the first search after the upgrade.

To make a household's index again (after a restore that skipped it, or a change to what is indexed), a person with `inventory:write` calls `POST /api/search/rebuild`; the job `search.rebuild` does the work.
