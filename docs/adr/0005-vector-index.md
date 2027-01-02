# 0005: Vectors live in an ordinary table and are compared in the API

Status: Proposed (2027-01-02)

## Context

Meaning and photo search (#40) keeps several text vectors per item and compares a query with all of them. Inventra brings no PostgreSQL of its own: a server uses one the owner already runs, and development and tests use `postgres:16-alpine`, which has no pgvector. The API runs as an ordinary role, not a superuser, so that row-level security applies, and the platform's restore uses that role with `pg_restore --exit-on-error`.

## Decision

- `search_vectors` is an ordinary, organization-scoped table with row-level security. A vector is a `Bytes` column holding little-endian float32 values of length 1.
- The model is `text-embedding-3-small` asked for **512 dimensions** (2 KB a vector).
- The API reads the organization's vectors of the current model and takes dot products. No index, no cache, nothing to install, no platform change, no seam request.
- Photo search has no image vectors. A photo is described in words, which are embedded, and then looked at again (#40). #65 measures it. Only if pictures miss its target (right item in the first three for 90%) is a seam request filed for image embeddings, which would add `embed` with a picture as input and a model that puts pictures and text in one space.

## Options and measurements

Measured on PostgreSQL 16.16, 4 cores, database on the same machine, row-level security forced, with throwaway scripts over random unit vectors. Median of 7 queries for the best 30, in milliseconds. An entry is one vector; an item has about four, so 20,000 entries is about 5,000 items. The time to embed the query is not included (median 250 ms, at most 272 ms, over 15 calls).

| Entries, dimensions | API (Prisma, chosen) | API (`pg`) | pgvector 0.6.0, exact | SQL over `real[]` | Table on disk |
|---|---|---|---|---|---|
| 1,000, 512 | 17 | 10 | 3 | 52 | 2.8 MB |
| 5,000, 512 | **59** | 41 | 15 | 262 | 13.8 MB |
| 20,000, 512 | 253 | 192 | 56 | 993 | 54.9 MB |
| 1,000, 1536 | 32 | 21 | 4 | 145 | 8.1 MB |
| 5,000, 1536 | 142 | 102 | 23 | 728 | 40.1 MB |
| 20,000, 1536 | 482 | 387 | 114 | 2945 | 160 MB |

The disk size was the same for `bytea`, `vector` and `real[]`.

| Option | Verdict |
|---|---|
| pgvector in the same database | Fastest, and row-level security applies. Rejected: it is not in `postgres:16-alpine`, a superuser must create it, and the restore fails (below). Whether the owner's server offers it was not checked |
| **Vectors in an ordinary table, compared in the API** | Chosen. Within 300 ms at 5,000 entries with room to spare, and still at 20,000 |
| Compared in SQL without an extension | Too slow |
| A separate vector store | Not needed: one more thing to run, back up and isolate |

### Backup and restore

`pg_dump` and `pg_restore` were run with the platform's flags as the ordinary role, restoring into a new, empty database.

| What | Dump | Restore | Result |
|---|---|---|---|
| Chosen table, 20,000 x 1536 | 16.4 s, 132 MB | 1.9 s | Same row count and checksum, row-level security and policy restored |
| Chosen table, 20,000 x 512 | 5.4 s, 44 MB | not run | |
| Database with pgvector | 58.8 s, 425 MB (three tables) | **fails** | `permission denied to create extension "vector"` |
| The same, extension created first by a superuser | | **fails** | `must be owner of extension vector` (on `COMMENT ON EXTENSION`) |

This was tried with the PostgreSQL tools, not through the app's Database backup screen.

### Is the right item in the first three?

40 items described by `gpt-6-luna` from pictures of the capture evaluation set (#37), three vectors each (what, use, looks), best one counts.

| Searches | 512 | 1536 |
|---|---|---|
| 35 written by purpose or other name: first / first three | 30 / 34 | 30 / 34 |
| 17 from another picture of an item (hidden, poor light, other view), described in words: first / first three | 17 / 17 | 17 / 17 |

The one miss in both was "how long is this shelf" for the tape measure. The pictures are drawings, the set is small and has no look-alikes, and the search words were written by the one who ran it. It shows 512 dimensions lose nothing here, not how good search is: that is #65.

## Consequences

- A new deployment needs nothing extra, and backup and restore need nothing new.
- A search reads about 10 MB at 5,000 entries and 40 MB at 20,000. Several large searches at once cost memory and time on the one API process.
- Changing the model or the dimensions rebuilds every vector.

## What would change this

- A household passes about 20,000 entries, or the comparison takes over 300 ms on the real server.
- #65 shows that 1536 dimensions find clearly more.
- The platform's restore copes with an extension that needs a superuser, and the owner's server offers pgvector. It would be 4 to 5 times faster.
