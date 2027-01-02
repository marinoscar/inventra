import type { TuiScreenProps } from '@marinoscar/platform-cli/tui';
import { ErrorNotice, Frame, ScrollBox } from '@marinoscar/platform-cli/tui/ui';
import { Text, useInput } from 'ink';
import { useState } from 'react';

import type { Page, Row } from '../inventory/api.js';
import { apiClient } from '../inventory/client.js';
import { toInventoryError } from '../inventory/errors.js';
import { whereLine } from '../commands/find.js';

export function FindScreen({ onDone }: TuiScreenProps) {
  const [words, setWords] = useState('');
  const [lines, setLines] = useState<string[]>();
  const [error, setError] = useState<string>();

  const search = async () => {
    setError(undefined);
    try {
      const found = await apiClient().get<Page<Row>>('/search', { query: { q: words.trim(), pageSize: 50 } });
      setLines(found.total ? found.items.flatMap((row) => [`${row.name}  ${row.totalQuantity} ${row.unit}`, `  ${whereLine(row)}`]) : ['Nothing found.']);
    } catch (failure) {
      setError(toInventoryError(failure).message);
    }
  };

  useInput((input, key) => {
    if (key.escape) onDone();
    else if (key.return) {
      if (words.trim()) void search();
    } else if (key.backspace || key.delete) setWords((text) => text.slice(0, -1));
    else if (input && !key.ctrl && !key.meta && !key.upArrow && !key.downArrow && !key.tab) setWords((text) => text + input);
  });

  return (
    <Frame title="Find" hints={['Enter search', 'Esc back']}>
      <Text>Words: {words}_</Text>
      {error ? <ErrorNotice message={error} /> : null}
      {lines ? <ScrollBox lines={lines} reservedRows={10} /> : null}
    </Frame>
  );
}
