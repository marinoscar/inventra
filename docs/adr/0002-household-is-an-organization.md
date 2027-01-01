# 0002 A household is an organization

**Status:** Proposed. Settled by [#16](https://github.com/marinoscar/inventra/issues/16), before the first domain table.

## Context

Every record belongs to a household, and no other household may see it. The platform already has organizations with members, roles, invitations, sharing, export and offboarding, and PostgreSQL row-level security on `org_id`.

## Proposed decision

A household is a platform organization. Every domain table carries `org_id` with forced row-level security, and links between domain tables include it. The app starts in the platform's single-organization mode, so the first deployment is one household. Setting `TENANCY_MODE=multi` adds more without a data change.

## Alternatives

| Option | Why not |
|---|---|
| Our own `households` table | Rebuilds membership, invitations and isolation, and leaves two boundaries to keep in step |
| A sharing group per household | Groups share records inside one organization; they do not isolate households |
| Records owned by a person | The household loses them when that person leaves |

## Consequences

- Isolation is enforced by the database, not only by queries.
- A person in two households switches between them; there is no combined view.
- Property-level access ("only the cabin") needs the sharing slice later.
- The screens say "household"; the platform's admin pages say "organization" until a label can be changed.
