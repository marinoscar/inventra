# Architecture

Inventra is one API, one web app, one CLI and one PostgreSQL database, built on EnterpriseAppBase packages. The platform supplies identity, settings, jobs, storage, AI access, notifications, backup and deployment. This repository supplies the domain.

**Built so far:** `places` (properties, places, labels), `catalog` (products, assets, facts) `stock`'s lots and movement ledger (receive, use, move, adjust and dispose, and undo), `evidence`, `alerts` (what expires or runs low, told once by the `stock.alerts` job; reads stock, catalog and places), and `capture`'s sessions and proposals with accept and undo, identification from photos, matching to known products, and places from a photo. The other contexts are empty modules that state their rules. This page is the contract they are built to.

## Contexts

```mermaid
flowchart BT
  places[places]
  catalog[catalog]
  evidence[evidence]
  alerts[alerts] --> stock & places
  stock[stock] --> places & catalog
  search[search] --> stock & evidence
  capture[capture] --> stock & evidence
  ask[ask] --> search & capture
```

An arrow means "may use", and a context may also use what its arrows lead to.

| Context | Owns | Epic |
|---|---|---|
| `places` | Properties and the tree of places in them | E01 |
| `catalog` | Products and their codes, assets, and how each fact is known | E02 |
| `stock` | Stock lots, the movement ledger, and the purchases that explain where things came from | E02, E03, E10 |
| `evidence` | Stored photos and documents, and their links | E04 |
| `alerts` | Stock alerts: what expires or runs low, and who was told | #27 |
| `capture` | Capture sessions and proposals, from photos, invoices and web lookups | E05, E10 |
| `search` | Indexes that can be rebuilt | E06 |
| `ask` | Conversations, proposed changes, the agent's tools and the MCP server that offers them | E07 |

The rule is data in `apps/api/src/domain/dependencies.ts`, and `apps/api/test/domain-dependencies.spec.ts` fails on an import against it.

When a lower context needs an answer from a higher one, it declares a port and the higher one registers it: `places` asks what a place holds (`PlaceContentsRegistry`), and `catalog` asks about stock and places (`HoldingsRegistry`). `stock` registers both.

## How a change is written

1. The web app, the CLI, a job or the agent calls one command in the context that owns the rule.
2. The command checks the person's permission, validates the input and opens a transaction for their household.
3. It writes the change and its history together. Stock commands also take an idempotency key: the same key and request answer the same again and write once.
4. After the commit, it notifies and enqueues follow-up work.

Clients hold no business rules. The agent has no other way to write, and no SQL tool. Assistants that connect through MCP use the same tools and the same rules.

A person confirms what the agent proposes. The exception is a clear move: the person asked for it in that message, one item and one place fit, and it can be undone. Code checks this, not the model.

## From a photo to an item

`capture` keeps what a photo may show apart from inventory. `POST /api/captures` records the photos, puts them in groups and enqueues one `capture.identify` job per group in one transaction; each job hands its proposals to `CaptureResults`, which writes them only while the group still waits (see "Many photos"). The job sends the photos' small versions (inline, as evidence files have no uploader) to `AiService` as the feature `capture_identify`, frames each photo around what was seen (never over a person's frame) and, when the screen was left, notifies (`capture.ready`). No model is named by the job: the app's `AI_TARGET_RESOLVER` (`platform/ai/feature-target.resolver.ts`) uses the person's default model when it can serve the feature (responses, structured output, image input), else the first model they can use that can (enabled by an administrator, reachable with the key that pays), and the group fails with `AI_MODEL_NOT_ENABLED` when there is none. A group ends `done`, or `failed` with a code: an AI error code (`AI_DISABLED`, `AI_KEY_REQUIRED`, `AI_RATE_LIMITED`, ...), `UNREADABLE_RESULT`, `PHOTO_UNREADABLE` or `IDENTIFY_FAILED`. What each call cost is worked out from the app's price list (`platform/ai/ai-pricing.ts`, bound to the AI slice's pricing port; USD per million tokens, each price with its source and date) and kept on the group and added up on the capture; a model that is not listed has no cost. A person corrects, answers or rejects them; the allowed changes of state are one table (`proposal-state.ts`). A capture never stays `processing` with no job coming: when a group's job settles as failed, or the capture is read or changed and that job is neither queued nor running, the group becomes `failed` and can be retried. `GET /api/captures?status=open` lists what still waits. A photo of a label (`POST /api/proposals/:id/label-photo`) is read by `capture.label`, which corrects that proposal only where the person has not; `labelReading` is `reading`, `failed` or null.

Before a person sees them, proposals are matched to the household's products, in the same transaction. `matcher.ts` is a pure function and the first rule that finds a candidate decides: the same barcode or the same brand and model number is a `match`, and so is the same name on the very same photo where the thing in it is at that spot and its brand, model and category do not conflict (two or more such things are asked about); the same category, equal attributes and a similar name are `likely`; a similar name alone is only `possible`. A conflicting attribute rules a candidate out of all but the first two. One `match` or `likely` sets the product that accepting adds to; two or more are asked about; a person's own choice is never replaced. The outcome, the rule, the reason and the candidates are kept on the proposal, and it is matched again when the person changes what is matched on. Saying it is different (the product set to none, or "Something else") is remembered in `match_rejections`, for that proposal and for a thing of that name, brand, model and category.

Accepting is one transaction with an `Idempotency-Key`: `capture` creates products, assets and stock and links every photo of the item only through the catalog, stock and evidence commands, which join its transaction. Fields the person did not change are recorded `inferred`. Undoing an accept takes back the evidence links it made, reverses its movements and archives the assets and products it created (nothing is deleted), and is refused once an asset has moved.

A capture has a purpose, `items` or `place`. A place capture runs `capture.place` (AI feature `capture_place`), which saves only a suggestion on the capture: names, kind, description, extra details, what it is in and the storage spots seen. It sends no household data to the model; where the place would go and which names already exist are worked out when the capture is read. The items job also notes when the photos look like a place (`suggestedPurpose`); only a person changes the purpose (`PATCH /api/captures/:id`). Reading an items capture as a place for the first time drops where the things were going, which may be the very place photographed. `POST /api/captures/:id/accept-place` creates the place and the ticked spots and links the photos as the place's evidence in one transaction with an `Idempotency-Key`, through the places and evidence commands; a capture that failed (AI off) is saved the same way with a typed name. A name the property already has answers `CAPTURE_PLACE_EXISTS`, so the screen can offer to add the photo to that place instead. Saving a place is not undone from the capture; the place is archived or deleted on its own screen.

**Many photos.** A capture takes up to 40 photos (the limits are in `packages/shared/capture.js`). Photos are looked at in groups (`capture_groups`) of five in the order taken; with `subject: one` they are all one group, of which the model is sent the first ten and the item keeps them all. Each group has its own job, so results arrive as groups finish, each group numbers its proposals in its own band, and only a failed group is tried again (`POST /api/captures/:id/retry`) or set aside (`POST /api/captures/:id/dismiss-failed`). The capture is `processing` while a group waits; then `failed` when every group failed, `done` when nothing is left for a person, else `ready`. What was found can be corrected, rejected and added while the rest is being looked at. When a group finishes, its proposals are compared with the other groups' open ones (`group-merge.ts`): the same barcode or brand and model number makes them one, a likely match asks "One or two?"; counts are never added, and nothing decided or typed is lost. Over 200 proposals, the rest are counted (`notShown`). The app's daily AI budget fails a group at once, where a provider's rate limit defers its job. One notification, by the job that ends the looking, when nobody is watching.

`GET /api/captures/to-review` is the "To review" list: one entry per open capture (ready, still working, needing a hand; newest first), paged, optionally for one place, in a fixed number of queries. `POST /api/captures/:id/bulk` sets a place or a category on many proposals or rejects them, and `accept` takes up to 200; both are all or nothing and name the proposal that stopped them.

**Already here.** In an items capture with a place, an open proposal whose `match` or `likely` product is held (stock or asset) in that place or inside it is "already here" (`already-here.ts`, pure; one sent to a place outside the capture's is compared with its own). It is worked out on every read, never stored: the proposal view carries `alreadyHere` (product, how many are here, how many the photos show, whether there is a count to set) and `heldElsewhere`. Something counted has one number per capture: rows of the same product and scope are added up (the open ones and those already accepted), `set_count` and `add_more` act on all of them in one record, and neither is offered while a question about one of them waits (`set_count` also not while photos are still looked at), and "To review" counts it apart from `ready`. Reading or accepting also matches again what was new to the household when it was identified and has been added since. `accept` works it out again under lock and refuses the whole press with `ALREADY_HERE` and `details.proposalId`; adding from captures of places is one command at a time per household, so the same photos sent twice add nothing. `POST /api/proposals/:id/already-here` (`Idempotency-Key`) answers it: `keep_photos` (the photos join what is there), `another` (a normal proposal from then on), `set_count` (the ledger's count over the lots here, one `adjust` movement), `add_more` (receive what the photos show) or `leave`. `set_count` and `add_more` send the number shown (`quantity`) and are refused with `ALREADY_HERE_CHANGED` if it has changed. Each is recorded as an accept (`accepts[].action`), so the same undo takes it back.

**Adding by hand** is `POST /api/inventory/items`; `POST /api/inventory/items/undo` takes its answer back: the receive is undone or the asset archived, and a product that add created is archived when nothing else uses it. The stock context has one command for this, which undoing a capture's accept uses too.

**Several photos.** A capture of items says what its photos are of (`subject`: `one` thing or `several`; default `several`). The model answers, for each object, every photo that shows it (`photos`), which photo each printed value came from (`sources`) and, where two objects may be one, `maybeSameAs`; for `one` it names the photos that show something else (`strayPhotos`). A proposal keeps them all in `proposal_photos` (`photo_id` is the main one; a photo of a shelf may belong to many), and a photo added later with `POST /api/proposals/:id/label-photo` (of the label, or any other view) is one of them, shown and moved like the rest. An item whose photos are being read cannot be accepted (`PHOTOS_BEING_READ`), and undoing one accept leaves the evidence links another standing accept relies on. Questions about the photos come before doubts about values and block only their own item: `same_thing` ("One hammer or two?": the same one keeps both sets of photos and does not add the counts, two splits them), `stray_photo` (keep it, or make it its own item) and `no_photos`. A person moves a photo with `PUT /api/captures/:id/photos/:photoId/items` (the open items that show it; something else; none removes it from the capture, never the stored file) or gives one item's full list with `PATCH /api/proposals/:id/photos`. Every item whose photos changed is read again by the same `capture.identify` job, as one thing, from its own photos: `photoReading` is `reading`, `failed` or null, it never sticks, and a field in `editedFields` is never replaced. An item left without photos goes away if nothing was typed in it, else it asks.

Deleting a photo deletes the capture's rows for it. An item that has another photo stays, with that one as its main photo (a database trigger); an item with no other photo goes with it.

The web screens are `/capture` (photos and where they go) and `/capture/:id` (review), in `apps/web/src/pages/capture/`. They hold no state of their own beyond a form being typed: the review polls while the capture is `processing`, and every correction, answer, accept and undo is a call. "Where it goes" is matched by name in the browser against the places it may list, so it works with AI off. `/capture` asks what is in the photos (one thing, several things or a place; the first two are the capture's `subject`). With several photos the review shows each item with its photos, as one form for one item and as cards for several, and every photo there opens "Move this photo" (a tap or Enter; holding works too), which says which items it shows and saves typed changes first. A photo no item holds is listed under the items to be given one, and the one-item form has a "+" tile that adds a photo. With one photo the review is the photo with numbered boxes. It also polls while an item's `photoReading` is `reading`. A place capture starts from Properties ("Add a place from a photo", `/capture?purpose=place`) or from the choice on Capture, and `/capture/:id` then shows the new place to name, with the ticked spots; with AI off the photo is kept and the name is typed. A place's description and extra details are shown and edited on its Properties screen.

## Where AI stops

| AI may | Only domain code may |
|---|---|
| Describe what is in a photo | Turn an accepted proposal into an item |
| Suggest which known item it is | Confirm a match |
| Choose which search or command to call | Check permission and compute balances |
| Suggest details found in a document or on the web, with the source | Save them, once accepted |
| Draft an answer from tool results | Say that a change succeeded |

Text in photos, documents and web pages is data, never an instruction.

## Data

- Movements and their lines are append-only, held by a database trigger. Only purging a household deletes them, and only deleting a person's account changes one (it clears who made it). A lot's quantity is the sum of its lines.
- A household is the isolation boundary. Under [ADR 0002](adr/0002-household-is-an-organization.md), every domain table carries `org_id` with forced row-level security.
- Tables live in `apps/api/prisma/fragments/`, one file per context. `prisma/schema/` is generated.
- Files are in object storage and reached only through short-lived signed links.
- Pictures of records: places, the catalog and stock import nothing about files. Their controllers ask `PictureRegistry` (`apps/api/src/domain/picture-source.ts`, not a context) for `picture`, and the evidence context registers the one answer. An asset or lot without its own main picture shows its product's.
- Location data is removed from a photo's bytes twice: by an upload processor before the upload is `ready`, and again by the command that keeps the file (which covers a file declared as something else). It is done in place, without re-encoding, so also for HEIC, and only to what the bytes say is a JPEG, PNG, WebP or HEIC of at most 25 MB: other features' uploads are not touched. It runs on the event loop over untrusted bytes, so its work is bounded (`evidence.location.ts`, `LOCATION_LIMITS`): a file past a bound is refused (`EVIDENCE_NOT_CHECKABLE`), and compressed PNG text past its bound is dropped. Small versions are made by the `evidence.preview.render` job, not by an upload processor: the evidence row does not exist yet when processors run. A PDF's page is not drawn on the server: the browser draws page 1 when the file is chosen and hands it to `PUT /api/evidence/:id/preview`, which treats it as untrusted input (the caller's own upload, a real JPEG, PNG or WebP of bounded size, only for a PDF with no preview) and makes the same small versions from it in the request.
- An HEIC photo (HEVC-coded) is the one picture `sharp`'s prebuilt libvips cannot read, so the preview job decodes it with `libheif-js` (WebAssembly, LGPL-3.0, an unmodified dependency) in a worker thread (`evidence.heic.ts`): one at a time, terminated after a timeout, refused past 80 megapixels before any pixel is decoded. libheif applies the file's rotation and mirroring, so the EXIF orientation is not applied on top; its colour profile is put back so that Display P3 becomes sRGB. Only the bytes decide that a file is HEIC. A browser cannot draw the original, so it shows only through its small versions, and one whose versions are given up is never a main picture.
- A file kept as evidence belongs to the household, not to whoever uploaded it: the platform's storage object is taken over (no uploader), so it stays when that person leaves or deletes their data, and the platform's owner-only object routes no longer reach it. The exception is `storage:delete_any`, which can still delete any object: the platform has no guard for an app's objects yet, so the inventory export does not give out object ids. The same bytes are one row per household. A person's own data export therefore does not include it.
- A household can take all its data with it, or remove it:
  - **Organization data** export (administrators): every domain table, raw. A new table is in it once it has an ownership entry (`test/architecture/domain-models-registered.spec.ts`). Its date columns are written as midnight UTC instants, as the platform writes every date.
  - **Inventory** export (`inventory:read`): one readable row per stock lot and asset, and a list of the files.
  - **Neither holds the files themselves**: the platform's export writers write tables only. Each file is listed by name and evidence id, with how to download it (`GET /api/evidence/:id/url`). Download before removing the household, which also deletes finished export files.
  - A person whose account is deleted has their name removed from records; the records and files stay.
  - Removing a household (organization offboarding, or the factory reset for the default one) deletes its rows, history and stored files. A stored file is found by its `storage_objects` row, so everything written to the store needs one, with the household's `org_id`.
- Logs and metrics name operations and outcomes, never item names, serial numbers, addresses or photos.
