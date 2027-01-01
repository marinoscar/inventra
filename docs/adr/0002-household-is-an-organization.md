# 0002 A household is an organization

**Status:** Accepted by the owner, January 1, 2027 ([#16](https://github.com/marinoscar/inventra/issues/16)).

## Context

Every record belongs to a household, and no other household may see it. The platform already has organizations with members, roles, invitations, sharing, export and offboarding, and PostgreSQL row-level security on `org_id`.

## Decision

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

## People and access

| Case | What happens |
|---|---|
| A person joins | In single mode, everyone on the allowlist who signs in joins the one household. In `multi` mode they join by invitation |
| A person leaves | Their membership ends and they see nothing more. The household keeps its records; only the link to who added them is cleared when the account is deleted |
| A person is in two households | They switch between them. Each session and access token works in one household at a time |
| A household ends | Its records, movements and files are removed together, after an export is offered |

**What an administrator can see.** An application administrator runs the deployment: settings, users, jobs, backups. In single mode they are also a member, so they see the household like anyone else. In `multi` mode the screens show them only households they belong to, but they can export any organization's data and restore backups, so they must be trusted. Row-level security protects households from each other, not from whoever runs the server.
