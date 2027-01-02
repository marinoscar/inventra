/**
 * What a `propose_*` tool (and `move_item` when it may not move) answers.
 * Nothing has happened yet. Each change is one command of the context that owns
 * the rule, with the input the API route takes, so confirming (#44) is running
 * it as the person who confirms. Names are data from records, for the screen.
 */
import type { UpdateAssetInput } from '../../catalog/assets.schemas';
import type { UpdateProductInput } from '../../catalog/products.schemas';
import type { EvidenceKind, LinkTargetKey } from '../../evidence/evidence.schemas';
import type { CreatePlaceDto, CreatePropertyDto, UpdatePlaceDto } from '../../places/places.schemas';
import type { CreateItemInput } from '../../stock/items.schemas';
import type { CreatePurchaseInput } from '../../stock/purchases.schemas';
import type { AdjustInput, DisposeInput, MoveInput, ReceiveInput, UseInput } from '../../stock/movements.schemas';

export type FileTarget = Partial<Record<Extract<LinkTargetKey, 'productId' | 'assetId' | 'placeId'>, string>>;

export type ProposedCommand =
  | { type: 'item.create'; input: CreateItemInput }
  /** The new item and what is known about buying it (`POST /api/purchases`, one line with `item`). */
  | { type: 'purchase.record'; input: CreatePurchaseInput }
  | { type: 'property.create'; input: CreatePropertyDto }
  | { type: 'place.create'; input: CreatePlaceDto }
  | { type: 'product.update'; id: string; input: UpdateProductInput }
  | { type: 'asset.update'; id: string; input: UpdateAssetInput }
  | { type: 'place.update'; id: string; input: UpdatePlaceDto }
  /** An upload is registered as evidence (`POST /api/evidence`), then linked; `main` also makes it the picture. */
  | { type: 'evidence.link'; file: { evidenceId: string } | { storageObjectId: string; kind: EvidenceKind }; target: FileTarget; main: boolean }
  | { type: 'picture.main'; evidenceId: string; target: FileTarget }
  | { type: 'movement.receive'; input: ReceiveInput }
  | { type: 'movement.use'; input: UseInput }
  | { type: 'movement.move'; input: MoveInput }
  | { type: 'movement.adjust'; input: AdjustInput }
  | { type: 'movement.dispose'; input: DisposeInput };

export interface ProposedChange {
  command: ProposedCommand;
  /** What confirming it needs. */
  permissions: readonly string[];
  /** What it is about, by id and name. `name` is null for a thing that does not exist yet and has none. */
  subject: { name: string | null; productId?: string; assetId?: string; lotId?: string; placeId?: string };
  /** The values as they are now, for the fields that change. */
  before?: Record<string, unknown>;
  /** Where it goes from and to, as names from the property down. */
  places?: { from?: string[]; to?: string[] };
}

export interface ProposalResult {
  proposal: { changes: ProposedChange[] };
}

export const proposal = (...changes: ProposedChange[]): ProposalResult => ({ proposal: { changes } });

