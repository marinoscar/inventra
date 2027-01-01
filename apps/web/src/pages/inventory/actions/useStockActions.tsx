import { useState, type ReactNode } from 'react';

import type { PlaceSelection } from '../../properties/PlacePicker';
import type { Lot } from '../itemApi';
import { AddDialog } from './AddDialog';
import { DisposeDialog } from './DisposeDialog';
import { FixCountDialog } from './FixCountDialog';
import { MoveAllDialog } from './MoveAllDialog';
import { MoveDialog, MoveThingDialog } from './MoveDialog';
import { MovementMessage } from './MovementMessage';
import type { ActionProduct, DialogProps, Recorded } from './types';
import { UseDialog } from './UseDialog';

export type StockAction =
  | { type: 'use' | 'move' | 'fix'; product: ActionProduct; lots: Lot[] }
  | { type: 'add'; product: ActionProduct; place: PlaceSelection | null }
  | { type: 'moveThing' | 'dispose'; assetId: string; name: string; from: { id: string; name: string } | null }
  | { type: 'moveAll'; from: { id: string; name: string } };

function ActionForm({ action, ...props }: DialogProps & { action: StockAction }) {
  switch (action.type) {
    case 'use':
      return <UseDialog product={action.product} lots={action.lots} {...props} />;
    case 'move':
      return <MoveDialog product={action.product} lots={action.lots} {...props} />;
    case 'fix':
      return <FixCountDialog product={action.product} lots={action.lots} {...props} />;
    case 'add':
      return <AddDialog product={action.product} place={action.place} {...props} />;
    case 'moveThing':
      return <MoveThingDialog assetId={action.assetId} name={action.name} from={action.from} {...props} />;
    case 'dispose':
      return <DisposeDialog assetId={action.assetId} name={action.name} from={action.from} {...props} />;
    case 'moveAll':
      return <MoveAllDialog from={action.from} {...props} />;
  }
}

/**
 * The actions of a screen: `start` opens a form, and `element` holds it and the
 * message that follows. `onChanged` reloads what the screen shows.
 */
export function useStockActions(onChanged: () => void): { start: (action: StockAction) => void; element: ReactNode } {
  /** `opened` makes every opening a new form, with a new idempotency key. */
  const [open, setOpen] = useState<{ action: StockAction; opened: number } | null>(null);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [count, setCount] = useState(0);

  const start = (action: StockAction) => {
    setRecorded(null);
    setCount(count + 1);
    setOpen({ action, opened: count + 1 });
  };

  const element = (
    <>
      {open && (
        <ActionForm
          key={open.opened}
          action={open.action}
          onClose={() => setOpen(null)}
          onDone={(done) => {
            setOpen(null);
            setRecorded(done);
            onChanged();
          }}
        />
      )}
      {recorded && <MovementMessage key={recorded.result.movement.id} recorded={recorded} onUndone={onChanged} onClose={() => setRecorded(null)} />}
    </>
  );

  return { start, element };
}
