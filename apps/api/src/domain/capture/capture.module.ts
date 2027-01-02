import { Module } from '@nestjs/common';

import { isSliceEnabled } from '../../platform/slices/manifest';
import { CatalogModule } from '../catalog/catalog.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PlacesModule } from '../places/places.module';
import { StockModule } from '../stock/stock.module';
import { InvoiceAcceptService } from './invoice-accept.service';
import { CaptureInvoiceHandler } from './invoice.job';
import { InvoicePages } from './invoice.pages';
import { CaptureAcceptService } from './capture-accept.service';
import { CaptureMatching } from './capture.matching';
import { CapturePresence } from './capture.presence';
import { CaptureProducts } from './capture.products';
import { CaptureRecovery } from './capture.recovery';
import { CaptureRepair } from './capture.repair';
import { CaptureReader } from './capture.reader';
import { CaptureResults } from './capture.results';
import { CaptureToReview } from './capture.to-review';
import { CapturesController, ProposalsController } from './captures.controller';
import { CapturesService } from './captures.service';
import { CaptureIdentifyHandler } from './identify.job';
import { CaptureLabelHandler } from './label.job';
import { CompletionController } from './completion.controller';
import { CaptureCompleteHandler } from './completion.job';
import { CompletionService } from './completion.service';
import { ProductLookupController } from './lookup.controller';
import { CaptureLookupHandler } from './lookup.job';
import { ItemLookupService } from './lookup.service';
import { CapturePhotoReread } from './photo-reread';
import { ProposalPhotosService } from './proposal-photos.service';
import { PlaceAcceptService } from './place-accept.service';
import { CapturePlaceHandler } from './place.job';

/** A capture starts from stored photos: without storage there is nothing to look at, and no route. */
const enabled = isSliceEnabled('storage');

/** Without the AI slice there is no `AiService`, and identification says `AI_DISABLED`. */
function aiModules() {
  if (!isSliceEnabled('ai')) return [];
  const { AiModule } = require('../../platform/ai/ai.config') as typeof import('../../platform/ai/ai.config');
  return [AiModule];
}

/**
 * Turns a photo, document or web lookup into proposals a person reviews.
 *
 * Owns:
 * - Capture session: the photos or documents of one capture.
 * - Group: photos of an items capture that one job looks at together.
 * - Proposal: one thing that may have been found.
 * - Proposal photo: which photos show a proposal, and where. `photo_id` is the main one.
 * - Label photo: a close photo of one proposal's label, kept on its capture.
 * - Accept: what one "add" made, so the same key answers again and it can be undone.
 * - Match rejection: "It is different", a product that is not offered for a thing again.
 *
 * Rules:
 * - A proposal is not inventory. Only an accepted one becomes an item, through the catalog and stock commands.
 * - A capture is for `items`, a `place` or an `invoice` (a receipt or order,
 *   `invoice.*.ts`): its proposals are the lines, read a few pages at a time, and
 *   accepting records the purchase through the stock context. How many is worked
 *   out in code (`invoice.pack.ts`), never by the model alone.
 * - A capture is for `items` or a `place`. A place from a photo (`place.*.ts`)
 *   is only a suggestion until a person saves it, through the places context:
 *   the place and the ticked spots in one transaction, the photos as its evidence.
 *   AI suggests the purpose; only a person changes it.
 * - Photos are looked at in groups of five, in the order taken; all the photos of
 *   one thing are one group, of which the model is sent ten. One job per group,
 *   so results arrive as groups finish and only a failed group is tried again.
 *   A group `done` is not read twice (`group-state.ts`, `capture.groups.ts`).
 * - The capture is `processing` while a group waits, `failed` when every group
 *   failed, `done` when nothing is left for a person, else `ready`. What was
 *   found can be reviewed and added while the rest is being looked at.
 * - The same thing in two groups (`group-merge.ts`): a barcode or brand and model
 *   make it one, whatever is asked about it; a likely match asks "One or two?",
 *   and "Two" gives the first its own count back. Counts are never added, and
 *   nothing a person decided or typed is lost.
 * - "Already here" (`already-here.ts`, pure; `capture.presence.ts` reads for it):
 *   in an items capture with a place, an open proposal whose `match` or `likely`
 *   product is held in that place or inside it (for one sent outside it: in its
 *   own). Worked out on every read, never stored, and again under lock when
 *   accepting, which refuses with `ALREADY_HERE`. Adding to places is one
 *   command at a time per household, so two presses never both add. "It is
 *   another" is kept on the proposal. Keeping the photos, setting the count
 *   (the ledger's count), adding more and leaving it are each recorded as an
 *   accept, so a repeated key answers the same and undo takes them back.
 *   Something counted has one number per capture: the rows of one product and
 *   scope are added up and decided together, and the number the person saw is
 *   sent and checked.
 * - What was matched to nothing is matched again when a capture of a place is
 *   read or accepted, if something added since now fits (`capture.repair.ts`,
 *   which locks each capture once, in one order, and only when the catalog or
 *   a photo's links changed).
 * - A capture takes 40 photos and gives at most 200 proposals; what is over is
 *   counted and said (`notShown`).
 * - One notification when the looking ends, by the job that ends it or by the
 *   recovery of one that was lost (`capture.announce.ts`), when nobody is watching.
 * - "To review" (`capture.to-review.ts`, `capture.sections.ts`) lists one entry
 *   per open capture, paged, in a fixed number of queries.
 * - Identification is a queue job that calls AI on the server, as the person who
 *   started the capture. What each call cost is kept from the app's price list
 *   (`platform/ai/ai-pricing.ts`); unknown stays unknown. Its prompt, schema and mapping (`identify.prompt.ts`,
 *   `identify.schema.ts`, `identify.map.ts`) are pure. What a photo says is data.
 * - A similarity score alone never confirms a match. `matcher.ts` (pure) decides,
 *   after identification and when a value it reads is changed; one product that
 *   fits is proposed, several are asked about, and a person's choice stands.
 *   A product archived since is matched again when the capture is read or
 *   accepted, so it never stops an accept.
 * - One question at a time: answering identification's asks its next doubt
 *   (category, sureness, count).
 * - A capture says whether its photos are of `one` thing or `several`. A
 *   proposal keeps every photo of its thing; accepting links them all as
 *   evidence, and undo takes those links back.
 * - Photos are moved by a person (`proposal-photos.service.ts`), while the
 *   capture is still looked at too, except those of a group not yet read. An item whose
 *   photos changed is read again by `capture.identify` (`photo-reread.ts`),
 *   which never replaces an edited field. One left without photos goes away,
 *   unless something was typed in it: then it asks.
 * - Questions about photos (`same_thing`, `stray_photo`, `no_photos`) come
 *   before doubts about values, and block only their own item.
 * - A label photo is read by `capture.label`, which corrects only what the
 *   person has not, on that proposal alone (`label.map.ts`, pure).
 * - Nothing stays `processing` or `reading` with no job coming: it is failed
 *   when the job settles, and when it is read or changed (`capture.recovery.ts`).
 * - Every change of a proposal's state is in `proposal-state.ts`; anything else is 409 `PROPOSAL_STATE`.
 * - A change to many proposals (`bulk`) follows the rules of the single ones and
 *   is all or nothing; a refusal names the proposal.
 * - An accept is one transaction, all or nothing, with an `Idempotency-Key`. A
 *   value the person did not change is stored as inferred, and the photo and
 *   its box become evidence of what was made.
 * - Every change to a capture locks its row first (`capture.scope.ts`).
 *
 * - A file added to an item (`completion.*.ts`, `capture.complete`) is kept with it at once; what it says
 *   is only offered: empty fields to fill, and a question where it disagrees. A guess never questions what
 *   was stated, read or seen. The same files are read once.
 *
 * - A web lookup (`lookup.*.ts`, `capture.lookup`) sends only the product's names and codes (and a
 *   receipt's line and shop), with the provider's web search; the app opens no address. Each value
 *   has the page it was cited from, is shown apart, and is stored only when accepted, as inferred,
 *   never over one stated or read. A proposal never waits for it.
 *   `GET|POST|PUT /api/products/:id/lookup`, `PUT /api/proposals/:id/web`.
 *   Each goods line of a receipt or order is looked up too, with its printed line and the shop.
 *
 * - `GET /api/captures/to-review`, `POST /api/captures/:id/bulk`,
 *   `POST /api/captures/:id/dismiss-failed`.
 * - `POST /api/captures`, `GET /api/captures[?status=]`, `GET /api/captures/:id`,
 *   `PATCH /api/captures/:id` (the place, the purpose), `POST /api/captures/:id/retry`,
 *   `POST /api/captures/:id/accept`, `POST /api/captures/:id/accepts/:acceptId/undo`,
 *   `POST /api/captures/:id/accept-place`,
 *   `PUT /api/captures/:id/photos/:photoId/items`.
 * - `PATCH /api/proposals/:id`, `POST /api/proposals/:id/reject`,
 *   `POST /api/proposals/:id/label-photo`, `PATCH /api/proposals/:id/photos`.
 *
 * `status=open` lists what still waits: processing, failed, and ready with an
 * open proposal, a place seen or a failed group.
 *
 * - "Bought before" (`bought-before.ts`, pure): a product with things that have no
 *   place is asked about before it is added (409 `BOUGHT_BEFORE`), and answered
 *   with `POST /api/proposals/:id/bought-before`.
 * Status: files added to an item later and completeness (E10.4, issue #62); sessions, proposals, accepting and undoing (E05, issue #32) and
 * identification from photos (#33), matching to known products (#34), the screens (#35) and a place
 * from a photo (#63), several photos of one item or of several (#119), and many photos at once,
 * reviewed in one place (#120) built. How good identification is, is measured by hand with
 * `scripts/eval-capture.mjs` over `evals/capture/` (#37, ADR 0003). Web lookups (#61) built. Documents: E10, issue #58.
 */
@Module({
  imports: enabled ? [PlacesModule, CatalogModule, StockModule, EvidenceModule, ...aiModules()] : [],
  controllers: enabled ? [CapturesController, ProposalsController, ProductLookupController, CompletionController] : [],
  providers: enabled ? [CaptureReader, CaptureToReview, CapturePresence, CaptureProducts, CaptureRecovery, CaptureRepair, CaptureLabelHandler, CapturesService, CaptureAcceptService, CaptureMatching, CaptureResults, CaptureIdentifyHandler, CapturePhotoReread, ProposalPhotosService, PlaceAcceptService, CapturePlaceHandler, InvoiceAcceptService, InvoicePages, CaptureInvoiceHandler, ItemLookupService, CaptureLookupHandler, CompletionService, CaptureCompleteHandler] : [],
  exports: enabled ? [CaptureReader, CaptureResults, CapturesService, ItemLookupService, CompletionService] : [],
})
export class CaptureModule {}
