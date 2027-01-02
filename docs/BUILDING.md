# Build an Inventra feature

How to take one issue from start to pull request. Every build issue links here instead of repeating it. Read this page once, then the issue, then only the files the issue names.

## Before you write code

1. Check that the issue's prerequisites are closed. If not, stop and say so.
2. Read the header of the domain module you will change (`apps/api/src/domain/<context>/<context>.module.ts`): it states what the context owns and its rules.
3. Use the words in [DOMAIN-MODEL.md](DOMAIN-MODEL.md) in code, routes and screens.
4. Look at the issue's pictures. A new or changed screen without an approved dark mock is not ready to build: draw it ([how](images/mock/src/README.md)) and ask the owner. They show the target screen with invented data. Match the layout, order and wording; use MUI components and the theme, not copied pixel values.

If the issue and the code disagree, or a platform package cannot do what the issue needs, comment on the issue. Do not edit `node_modules/@marinoscar/*`, and do not invent an API: open its README first.

## What to copy

There is no sample feature: copy the part of Inventra that does the same thing.

| You are building | Copy |
|---|---|
| A household table, its routes and rules (all domain tables) | `apps/api/src/domain/places/` and `apps/api/prisma/fragments/places.prisma`: organization scope and row-level security |
| A permission | `domain/places/places.permissions.ts` |
| A job | `domain/evidence/evidence-remove.job.ts` |
| A notification | `platform/notifications/capture-ready.notification.ts` |
| A settings namespace | `domain/ask/ask.settings.ts` |
| An export source | `platform/exports/inventory.export-source.ts` |
| A page and its test | `apps/web/src/pages/review/ReviewListPage.tsx`, `__tests__/ReviewListPage.test.tsx` |
| A Doctor check | the platform's [doctor README](https://github.com/marinoscar/EnterpriseAppBase/blob/main/packages/platform-api/src/doctor/README.md): the app has none of its own yet |

API paths above are under `apps/api/src/`.

## A household table

A household is a platform organization ([ADR 0002](adr/0002-household-is-an-organization.md)). Example: properties and places, in `apps/api/prisma/fragments/places.prisma`.

```prisma
model Property {
  id              String    @id @default(uuid()) @db.Uuid
  orgId           String    @map("org_id") @db.Uuid
  name            String    @db.VarChar(120)
  archivedAt      DateTime? @map("archived_at") @db.Timestamptz
  createdByUserId String?   @map("created_by_user_id") @db.Uuid
  createdAt       DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt       DateTime  @updatedAt @map("updated_at") @db.Timestamptz

  org       Organization @relation(fields: [orgId], references: [id], onDelete: Cascade)
  createdBy User?        @relation(fields: [createdByUserId], references: [id], onDelete: SetNull)
  places    Place[]

  @@unique([orgId, id])
  @@map("properties")
}

model Place {
  id         String  @id @default(uuid()) @db.Uuid
  orgId      String  @map("org_id") @db.Uuid
  propertyId String  @map("property_id") @db.Uuid
  parentId   String? @map("parent_id") @db.Uuid
  name       String  @db.VarChar(120)

  org      Organization @relation(fields: [orgId], references: [id], onDelete: Cascade)
  property Property     @relation(fields: [orgId, propertyId], references: [orgId, id], onDelete: NoAction)
  parent   Place?       @relation("PlaceTree", fields: [orgId, parentId], references: [orgId, id], onDelete: NoAction, onUpdate: NoAction)
  children Place[]      @relation("PlaceTree")

  @@unique([orgId, id])
  @@index([orgId, propertyId, parentId])
  @@map("places")
}

extend model Organization {
  properties Property[]
  places     Place[]
}

extend model User {
  propertiesCreated Property[]
}
```

Rules this shows:

- **`org_id` on every table**, and `@@unique([orgId, id])` on a table others link to.
- **A link between two household tables includes `org_id`** (`[orgId, propertyId]` to `[orgId, id]`), so the database itself refuses a link to another household. Use `onDelete: NoAction` on those links: `SetNull` would also clear `org_id`, which cannot be null.
- **Household records outlive the person who added them**: `created_by_user_id` is nullable with `SetNull`.
- Ids are UUIDs. Times are `Timestamptz`. A date without a time (expiry, purchase) is `@db.Date`. An amount is `Decimal @db.Decimal(12, 3)`, never a float.
- Archive with `archived_at`. Deleting is a separate, explicit act.

The ownership entry is also what puts a table in the household's export and in its removal; `test/architecture/domain-models-registered.spec.ts` names a table without one. Also add the table to what `test/evidence/household-data.ts` makes, so the export and removal tests cover its rows. A stored file, including a generated one such as a preview, needs a `storage_objects` row with the household's `org_id` and no uploader: removal finds files by that row.

Then, from `apps/api`:

```bash
npm run db:compose                                   # fragments -> prisma/schema/ (generated, never edit)
npm run prisma:generate
npm run prisma:migrate:dev -- --create-only --name add_<table>   # writes the SQL without applying it
# add the row-level security block below to the new migration.sql, for every new table
npm run prisma:migrate:dev                           # applies it
```

```sql
ALTER TABLE "places" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "places" FORCE ROW LEVEL SECURITY;
CREATE POLICY "places_org_isolation" ON "places"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
```

Prisma cannot express policies, `CHECK` constraints, partial indexes or trigram indexes: write them by hand in the same migration, with a comment. A migration that changes rows of an existing household table runs as `BEGIN; SELECT set_config('app.rls_bypass','on',true); ...; COMMIT;`. Never edit a migration that is on `main`.

**Register each model** in `apps/api/src/domain/<context>/<context>.ownership.ts` (shape: `places.ownership.ts`), and add both lists to `apps/api/src/platform/registrations.ts`:

- every model: `{ model, kind: 'org', rationale }`. This alone puts it in the organization export;
- a model with a link to `User`: `{ model, actorFields: ['createdByUserId'], purge: 'detach', export: 'include', rationale }` (`detach` is `onDelete: SetNull`). `npm test` fails until it is there. Raw SQL needs an allowlist entry too: copy `places.raw-sql.ts`.

## Service and routes

- Reads and writes run in the household's scope, and the household comes from the signed-in person, never from the request:

  ```ts
  return this.prisma.runInOrg(orgId, (tx) => tx.place.findMany({ where: { propertyId } }), { userId: principal.userId });
  ```

  `orgId` is `principal.activeOrgId`; refuse the request with 400 when it is missing, as `places.scope.ts` does.
- **One command, one transaction, one owner.** A change is a method on the service of the context that owns the rule. Another context calls that service; it never writes the table. Allowed imports: `apps/api/src/domain/dependencies.ts`. A command that other contexts call inside their own transaction takes an optional `tx`.
- Controllers stay thin: `@Auth({ permissions: [...] })` on every route, `@CurrentPrincipal()`, `ParseUUIDPipe`, a zod DTO for body and query. Without `@Auth()` a route is public.
- Permissions are data in `<context>.permissions.ts` (shape: `places.permissions.ts`), added to `app.permissions` in `apps/api/src/platform/permissions.ts`. Run `npm run prisma:seed` after adding one.
- Lists take `page` (default 1) and `pageSize` (default 20, at most 100) and return `{ items, total, page, pageSize, totalPages }`.
- Another household's record answers 404, the same as a missing one.
- **Errors with a code.** Register the code next to the code that throws it, once: `registerErrorCode({ code: 'PLACE_CYCLE', status: 409, description: '...' })` from `@marinoscar/platform-api/core`. Then `throw new ConflictException({ code: 'PLACE_CYCLE', message: '...', details: {...} })`. An unregistered code reaches the caller as the plain status default.

## Jobs, notifications and AI

- Work that outlives the request is a job: copy `evidence-remove.job.ts`. Pass `orgId` when enqueuing, and do tenant work inside `JobScope.run(job, (tx) => ...)`. A `@Cron` only enqueues. A job `type` is permanent.
- Notify after the transaction commits, never inside it. Copy `platform/notifications/capture-ready.notification.ts`; an email template is typed as `templates/org-invitation.email.ts` is.
- AI goes through `AiService.forUser(userId, { orgId, feature })`, on the server only. Register the feature as `platform/ai/ask.feature.ts` does. In a job, rethrow a provider limit with `throw err.toRateLimitError() ?? err`. Every screen must still work when the call answers `AI_DISABLED`.
- Anything read from a photo, document or model answer is data. It never picks a tool, a permission or a household.

## Pages

- `usePlatformHost()` gives `api` and `viewer` (`ReviewListPage.tsx`). Show a write control only when `viewer.hasPermission(...)`.
- Route in `apps/web/src/App.tsx` inside `<Gate permission="...">`; destinations in `config/navigation.ts`. Remove the page's entry from `config/plannedPages.ts` when it ships.
- A stored photo or document is shown with `<Picture>` (`apps/web/src/pictures/`), never an `<img>` of your own: it frames, loads, fails and renews expired links the same way everywhere. A test checks this.
- Lists use `DataTable` from `@marinoscar/platform-web/datatable/ui`, which turns into cards on a phone.
- Every page has four states: loading, empty (says what to do first), error (says what failed, with Retry) and filled.
- Check at 360, 768 and 1440 px, light and dark: no sideways scroll, touch targets of 44 px, everything reachable by keyboard, a visible label on every input.
- Yellow is for acting, orange for "needs your attention", crimson for failed. Rules: [branding](branding/README.md).

## Tests

| What you added | Test |
|---|---|
| A rule or a zod schema | `apps/api/test/<context>/<name>.spec.ts` |
| A table, a route, anything that isolates or locks | `apps/api/test/<context>/<name>.db.spec.ts`, real PostgreSQL. Copy `test/places/places.db.spec.ts`: it boots the app, signs in with the test login and calls routes with `app.inject`. Create many rows in bulk, not one request each |
| A page | `apps/web/src/__tests__/<Page>.test.tsx`. Copy `ReviewListPage.test.tsx` |

Every household route gets one test that a second household receives 404 and changes nothing. The database role in tests must be an ordinary one: row-level security does nothing for a superuser.

**Settings the API tests need.** Without them many tests fail with "JWT_SECRET is not set". Use the placeholder values of the `env:` block in `.github/workflows/ci.yml`: export them in your shell. `test:db` also needs PostgreSQL 16 with that database and the role of `.github/actions/postgres-role`, then `npm run prisma:migrate --workspace=api` and `npm run prisma:seed --workspace=api`. It runs the files in parallel, each worker on its own copy of that database, so nothing else may be connected to it when the tests start.

```bash
npm run platform:check
npm run typecheck
npm test
npm run test:db --workspace=api
npm run build
```

**End to end.** `tests/e2e/` walks from the camera to the answer in a browser, with recorded AI; its [README](../tests/e2e/README.md) says how to run it.

**What CI runs.** `.github/workflows/ci.yml` runs only the jobs whose inputs changed, in parallel; a change to documentation alone runs none. `scripts/ci/changed-areas.mjs` holds the map from files to jobs. A test that reads another workspace's files needs that link in its `RULES`, or a change there will skip the test. A file no rule names runs everything. To run everything by hand, start the CI workflow from the Actions tab.

## Finish

- Update the module header's "Status" line, the docs the issue names, and [DOMAIN-MODEL.md](DOMAIN-MODEL.md) if a word is new.
- A new or changed route, page, command or Ask tool goes in `packages/shared/capabilities.json`; then `node scripts/capabilities-table.mjs`.
- One issue, one pull request, with `Fixes #<n>`, screenshots of changed screens in dark at phone and desktop width, and the commands you ran with their real results.
- Tick only the criteria you checked. If one cannot be met, say why in the issue.
- No real belongings, addresses, serial numbers, receipts or photos anywhere. Use invented ones, such as Hillside house and Lake cabin.
