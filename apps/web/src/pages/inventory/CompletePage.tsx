// `/inventory/complete`: "Complete my items", those with the most missing first.
import { useCallback, useState } from 'react';
import { Box, Button, Chip, Container, Link, Stack, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import type { IncompleteItem } from './completionApi';
import { RecordState, useRecord } from './ItemPage';

interface Page {
  items: IncompleteItem[];
  totalPages: number;
}

export function CompletePage() {
  const { api } = usePlatformHost();
  const [page, setPage] = useState(1);
  const { data, error, reload } = useRecord(useCallback(() => api.get<Page>(`/completeness?page=${page}`), [api, page]));
  return (
    <Container maxWidth="md" sx={{ py: 3 }}>
      <Typography variant="h4" component="h1">
        Complete my items
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Those with the most missing come first. Open one and take a photo of its label or receipt.
      </Typography>
      {!data ? (
        <RecordState error={error} onRetry={() => void reload()} />
      ) : data.items.length === 0 ? (
        <Typography>Nothing is missing.</Typography>
      ) : (
        <Box component="ul" sx={{ listStyle: 'none', p: 0 }}>
          {data.items.map((item) => (
            <Box component="li" key={item.productId} sx={{ py: 1.5, borderTop: 1, borderColor: 'divider' }}>
              <Link component={RouterLink} to={`/inventory/products/${item.productId}`} sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontWeight: 600 }}>
                {item.name}
              </Link>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {item.missing.map((each) => (
                  <Chip key={each.key} size="small" color="warning" variant="outlined" label={each.label} />
                ))}
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {data && data.totalPages > 1 && (
        <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)} sx={{ minHeight: 44 }}>
            Previous
          </Button>
          <Button disabled={page >= data.totalPages} onClick={() => setPage(page + 1)} sx={{ minHeight: 44 }}>
            Next
          </Button>
        </Stack>
      )}
    </Container>
  );
}
