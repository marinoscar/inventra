// The newest things, as the inventory orders them.
import { Box, Divider, Link, List, ListItemButton, ListItemText, Paper, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import type { InventoryRow } from '../inventory/api';
import { amount } from '../inventory/itemApi';

const where = (row: InventoryRow) => {
  const path = row.places[0]?.path;
  const place = path ? path.slice(1).join(', ') || path[0]! : 'No place yet';
  return row.kind === 'stock' && row.totalQuantity !== 1 ? `${amount(row.totalQuantity, row.unit)}, ${place}` : place;
};

export function JustAdded({ items }: { items: InventoryRow[] }) {
  return (
    <Paper variant="outlined" component="section" aria-label="Just added" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', pb: 1.5 }}>
        <Typography variant="h6" component="h2">
          Just added
        </Typography>
        <Link component={RouterLink} to="/inventory?sort=-added" underline="hover" sx={{ py: 1 }}>
          See all
        </Link>
      </Box>
      <Divider />
      {items.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Nothing added yet.
        </Typography>
      )}
      <List disablePadding>
        {items.map((row) => (
          <ListItemButton
            key={`${row.productId}:${row.assetId ?? ''}`}
            component={RouterLink}
            to={row.assetId ? `/inventory/assets/${row.assetId}` : `/inventory/products/${row.productId}`}
            divider
            sx={{ px: 0, gap: 2 }}
          >
            <Picture picture={row.picture} alt={row.name} use="list" categoryId={row.category} retry={false} />
            <ListItemText primary={row.name} secondary={where(row)} slotProps={{ primary: { sx: { fontWeight: 600 } } }} sx={{ overflowWrap: 'anywhere' }} />
          </ListItemButton>
        ))}
      </List>
    </Paper>
  );
}
