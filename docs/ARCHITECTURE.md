# Architecture

Inventra is one API, one web app, one CLI and one PostgreSQL database, built on EnterpriseAppBase packages. The platform supplies identity, settings, jobs, storage, AI access, notifications, backup and deployment. This repository supplies the domain.

**Today only the skeleton exists.** The contexts below are empty modules that state their rules. This page is the contract they are built to.

## Contexts

```mermaid
flowchart BT
  places[places]
  catalog[catalog]
  evidence[evidence]
  stock[stock] --> places & catalog
  search[search] --> stock & evidence
  capture[capture] --> stock & evidence
  ask[ask] --> search & capture
```

An arrow means "may use", and a context may also use what its arrows lead to.

| Context | Owns | Epic |
|---|---|---|
| `places` | Properties and the tree of places in them | E01 |
| `catalog` | Products and assets | E02 |
| `stock` | Stock lots and the movement ledger | E02, E03 |
| `evidence` | Stored photos and documents, and their links | E04 |
| `capture` | Capture sessions and proposals | E05 |
| `search` | Indexes that can be rebuilt | E06 |
| `ask` | Conversations and proposed changes | E07 |

The rule is data in `apps/api/src/domain/dependencies.ts`, and `apps/api/test/domain-dependencies.spec.ts` fails on an import against it.

## How a change is written

1. The web app, the CLI, a job or the agent calls one command in the context that owns the rule.
2. The command checks the person's permission, validates the input and opens a transaction for their household.
3. It writes the change and its history together. Stock commands also take an idempotency key.
4. After the commit, it notifies and enqueues follow-up work.

Clients hold no business rules. The agent has no other way to write, and no SQL tool.

## Where AI stops

| AI may | Only domain code may |
|---|---|
| Describe what is in a photo | Turn an accepted proposal into an item |
| Suggest which known item it is | Confirm a match |
| Choose which search or command to call | Check permission and compute balances |
| Draft an answer from tool results | Say that a change succeeded |

Text in photos, documents and web pages is data, never an instruction.

## Data

- A household is the isolation boundary. Under the proposed [ADR 0002](adr/0002-household-is-an-organization.md), every domain table carries `org_id` with forced row-level security.
- Tables live in `apps/api/prisma/fragments/`, one file per context. `prisma/schema/` is generated.
- Files are in object storage and reached only through short-lived signed links.
- Logs and metrics name operations and outcomes, never item names, serial numbers, addresses or photos.
