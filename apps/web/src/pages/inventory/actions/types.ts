import type { Lot } from '../itemApi';
import type { MovementResult } from '../movementApi';

/** What the forms need to know about the product. */
export interface ActionProduct {
  id: string;
  name: string;
  unit: string;
  categoryId: string | null;
  totalQuantity: number;
}

/** What to tell the person once the server has recorded it. */
export interface Recorded {
  result: MovementResult;
  title: string;
  detail?: string;
}

export interface DialogProps {
  onDone: (recorded: Recorded) => void;
  onClose: () => void;
}

export interface LotDialogProps extends DialogProps {
  product: ActionProduct;
  /** Held lots, the one to pick first. */
  lots: Lot[];
}
