# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- A scanned page in a PDF (JPEG 2000 or JBIG2 pictures) is no longer blank in the viewer or in its preview: the web app now ships the pdf.js decoders for them. A PDF preview made before this stays blank until the file is added again.
- A crafted photo can no longer hold the API for seconds: location removal works within bounds and refuses a file past them; pictures over 80 megapixels get no small versions ([#98](https://github.com/marinoscar/inventra/issues/98)).
- Location removal only reads and rewrites JPEG, PNG, WebP and HEIC files of at most 25 MB, so other uploads (an archive, a large file) no longer fail or change; it also empties a location block that holds an odd entry ([#98](https://github.com/marinoscar/inventra/issues/98)).
- Retrying an upload whose answer was lost works, leaving the uploader removes files that were never recorded, and a place shows its first photo as the main one without a reload ([#98](https://github.com/marinoscar/inventra/issues/98)).
- The inventory export no longer lists the storage id of a file, only its evidence id ([#98](https://github.com/marinoscar/inventra/issues/98)).

### Changed

- CI runs only the checks a change affects, in parallel, with cached dependencies. The database tests run in parallel too, each worker on its own copy of the database, split over three machines.
- A thing you got rid of comes back with Undo in its history, not with Restore. An archived thing cannot be moved, an archived product takes no stock back, and a move is not undone into an archived place.
- Move everything takes at most 2000 things at a time.
- An asset's place changes only by moving it: `PATCH /api/assets/:id` no longer accepts `placeId`.
- A lot that has been emptied holds nothing: it is not counted in its place and does not stop the place being deleted.

### Added

- HEIC photos (what an iPhone takes) the browser could not convert now get small versions, so they show in lists, cards, the viewer and the evidence page; Download still gives the original. The server decodes them with `libheif-js` (LGPL-3.0, used unmodified) in a worker thread, one at a time, with a timeout and the 80-megapixel cap. The ones given up on before are tried again by a migration ([#105](https://github.com/marinoscar/inventra/issues/105)).
- Pictures ready to show: every kept photo gets small WebP versions (320, 960 and 1,920 px, never enlarged, deleted with the photo and with the household), its size, colour, white backdrop and an automatic frame. Lists and item responses carry `picture`; `PATCH /api/evidence/:id/focus` saves a person's frame, which nothing automatic replaces, and `PUT /api/inventory/{products,assets,places}/:id/main-picture` chooses the main picture. ([#66](https://github.com/marinoscar/inventra/issues/66)).
- PDF previews: when a PDF is chosen in the web app, the browser draws page 1 and the API keeps it as the file's small versions (`PUT /api/evidence/:id/preview`); a PDF added another way shows a document icon. Documents get no automatic frame, so small they show the top of the page. On a phone, picture cards now download the 960 px version instead of the 1,920 px one unless the card needs it: 50 cards stay under 10.5 MB even for pictures that do not compress, and usually far below ([#97](https://github.com/marinoscar/inventra/issues/97)).
- No stored photo says where it was taken: the API removes location data from every uploaded photo, without re-encoding it, also when the browser did not ([#29](https://github.com/marinoscar/inventra/issues/29)).
- Photos and documents on the screens: a card on a product, a tracked thing and a place (add new files or link one already stored), and a page per file (`/evidence/:id`) with the photo or PDF, what it supports, the region that proves a detail, Download, linking, and removing a link or deleting the file. Each detail says how it is known (Suggested, You said so, Read from a document, Checked), by whom and when. The API gained `GET /api/places/:id` and `GET /api/lots/:id`, and facts now name who recorded them ([#30](https://github.com/marinoscar/inventra/issues/30)).
- Take the household's data with you: an **Inventory** export (CSV, XLSX or JSON) with one row per stock lot and tracked thing, its full place, attributes, dates, quantity and how each field is known, and a list of the files with how to download each. The files themselves are not inside any export ([#31](https://github.com/marinoscar/inventra/issues/31)).
- Pictures: Inventory has List and Pictures (remembered on the device), items show their main picture, and a viewer turns through photos and documents with zoom, "Use as main picture" with Undo, and "Adjust frame". Every stored picture is drawn by one component (`apps/web/src/pictures/`) ([#67](https://github.com/marinoscar/inventra/issues/67)).
- Photos and documents: keep an uploaded JPEG, PNG, WebP, HEIC or PDF (25 MB at most) as evidence of a product, asset, stock lot, place or movement, stored once per household, opened through links that expire after 5 minutes, and deleted only after seeing what loses support (`/api/evidence`). The file stays when the person who added it leaves. A first photo becomes the item's main picture ([#28](https://github.com/marinoscar/inventra/issues/28)).
- Photo upload component for the web app and phones, not on a screen yet: photos are turned upright, shrunk and saved again without location data before they are sent, three at a time, with progress, retry and cancel; "Saved" shows only after the API recorded the file ([#29](https://github.com/marinoscar/inventra/issues/29)).
- Undo for any recorded change, as a new entry that reverses it, with a plain reason when it no longer can be (`POST /api/movements/:id/undo`) ([#25](https://github.com/marinoscar/inventra/issues/25)).
- Movement ledger: every change in quantity or place is recorded and cannot be rewritten (`POST /api/movements/{receive,use,move,move-all,adjust,dispose}` with an `Idempotency-Key` header, `GET /api/movements`). Lots that existed before get an "Opening balance" entry ([#24](https://github.com/marinoscar/inventra/issues/24)).
- Use, Add, Move and Fix count on a product, Move and Get rid of on a tracked thing, and the same on what is in a place, with Move everything: forms that become bottom sheets on a phone, and a message with the server's new balance and Undo for ten seconds ([#26](https://github.com/marinoscar/inventra/issues/26)).
- Undo on a history entry that can still be undone; an undone one is marked and leads to its reversal, and a refusal says why ([#25](https://github.com/marinoscar/inventra/issues/25)).
- History card on a product and on a tracked thing: what was added, used, moved, fixed or got rid of, in plain sentences, newest first; used-up stock is no longer listed under "Where they are" ([#24](https://github.com/marinoscar/inventra/issues/24)).
- Inventory list: everything the household has, with search by name, filter chips, sorting and paging kept in the address (`GET /api/inventory`). Stock that is only partly placed says so.
- Adding by hand (`/inventory/new`, `POST /api/inventory/items`) with an offer to add to a similar item, and screens for a product (`/inventory/products/:id`) and a tracked thing (`/inventory/assets/:id`) with edit, archive and restore; `GET /api/assets/:id`. Archiving a product that still has stock keeps the count, when the person confirms it. The inventory list has an Archived filter ([#23](https://github.com/marinoscar/inventra/issues/23)).
- Inventra brand: mark, yellow-on-black light and dark themes, self-hosted type.
- Ask destination, marked "Not built yet".
- Properties page: properties and the places inside them (tree on a wide screen, one level at a time on a phone), with add, rename, move, archive, restore and delete, and a reusable place picker.
- Place QR labels: print labels for a place and everything in it (62 × 29 mm, 50 × 25 mm, A4 or Letter sheets of 24); scanning one opens the place after sign-in; a label can be replaced.
- Domain skeleton under `apps/api/src/domain/` with an enforced dependency rule.
- Product README, architecture, domain model, roadmap, brand guide and first decisions.
- Items API: products with their codes, assets and stock lots (`/api/products`, `/api/assets`, `/api/lots`), each field marked with how it is known, isolated per household, with the `inventory:read` and `inventory:write` permissions. A place holding a lot or an asset cannot be deleted ([#20](https://github.com/marinoscar/inventra/issues/20)).
- Properties and places API: a household's sites and the tree of places inside them, isolated per household, with the `places:read` and `places:write` permissions ([#17](https://github.com/marinoscar/inventra/issues/17)).
- Category registry: eleven categories with typed, versioned attributes and extra details, shared by the API and the web app, unit conversion, `GET /api/categories` and attribute checks when a product is saved ([#21](https://github.com/marinoscar/inventra/issues/21)).

## [0.1.0] - 2027-01-01

### Added

- Initial project, started from the platform starter.
