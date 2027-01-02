import type { TuiScreenProps } from '@marinoscar/platform-cli/tui';
import { ErrorNotice, Frame, ScrollBox } from '@marinoscar/platform-cli/tui/ui';
import { Text, useInput } from 'ink';
import { useEffect, useState } from 'react';

import { placeTree } from '../inventory/api.js';
import { apiClient } from '../inventory/client.js';
import { toInventoryError } from '../inventory/errors.js';
import { treeLines } from '../commands/places.js';

export function PlacesScreen({ onDone }: TuiScreenProps) {
  const [lines, setLines] = useState<string[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let open = true;
    void (async () => {
      try {
        const tree = await placeTree(apiClient());
        if (open) setLines(tree.length ? treeLines(tree) : ['No places yet.']);
      } catch (failure) {
        if (open) setError(toInventoryError(failure).message);
      }
    })();
    return () => {
      open = false;
    };
  }, []);

  useInput((_input, key) => {
    if (key.escape || key.return) onDone();
  });

  return (
    <Frame title="Places" hints={['↑↓ scroll', 'Esc back']}>
      {error ? <ErrorNotice message={error} /> : lines ? <ScrollBox lines={lines} reservedRows={8} /> : <Text>Loading…</Text>}
    </Frame>
  );
}
