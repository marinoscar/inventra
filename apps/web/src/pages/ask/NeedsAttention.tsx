// What waits for the person: what expires or runs low, questions about captures
// and things without a place. The API decides what those are. Return dates come with purchases (#59).
import { useEffect, useState } from 'react';
import { Box, Chip, Divider, List, ListItemButton, ListItemText, Paper, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { listToReview } from '../capture/api';
import { listInventory } from '../inventory/api';
import { listAlerts, type Alert } from '../inventory/alertsApi';

/** Alerts named here; the rest are counted in one row for each kind. */
const ALERTS_SHOWN = 5;

const MORE: Record<Alert['kind'], string> = { expired: 'more expired', expiring: 'more expiring', low: 'more running low' };

const shortDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const amount = (quantity: number, unit: string) => (unit === 'each' ? `${quantity}` : `${quantity} ${unit}`);

function alertEntry(alert: Alert): Entry {
  const to = `/inventory/products/${alert.productId}`;
  if (alert.kind === 'low') {
    return { key: alert.id, to, title: `${alert.name} is low`, detail: `${amount(alert.quantity, alert.unit)} left, you keep ${alert.keepAtLeast}`, Icon: Inventory2OutlinedIcon };
  }
  const verb = alert.kind === 'expired' ? 'expired' : 'expires';
  const held = `${amount(alert.quantity, alert.unit)}, ${alert.place ?? 'no place'}`;
  return { key: alert.id, to, title: `${alert.name} ${verb} ${shortDate(alert.expiresOn!)}`, detail: held, Icon: AccessTimeIcon };
}

interface Entry {
  key: string;
  to: string;
  title: string;
  detail: string;
  Icon: typeof HelpOutlineIcon;
}

export function NeedsAttention({ version = 0 }: { version?: number }) {
  const { api, viewer } = usePlatformHost();
  const capture = viewer.hasPermission('capture:use');
  const read = viewer.hasPermission('inventory:read');
  const [entries, setEntries] = useState<Entry[] | null>(null);

  useEffect(() => {
    let current = true;
    // Either answer missing leaves the other one.
    void Promise.all([
      capture ? listToReview(api, 1, 20).catch(() => null) : null,
      read ? listInventory(api, new URLSearchParams({ noPlace: 'true', pageSize: '1' })).catch(() => null) : null,
      read ? listAlerts(api).catch(() => null) : null,
    ]).then(([review, unplaced, alerts]) => {
      if (!current) return;
      const questions: Entry[] = (review?.items ?? [])
        .filter((batch) => batch.counts.questions > 0)
        .slice(0, 3)
        .map((batch) => ({
          key: batch.id,
          to: `/capture/${batch.id}`,
          title: `${batch.counts.questions} ${batch.counts.questions === 1 ? 'question' : 'questions'} about ${batch.title ?? 'your photos'}`,
          detail: batch.place ? batch.place.path.join(', ') : 'From your photos',
          Icon: HelpOutlineIcon,
        }));
      const total = unplaced?.total ?? 0;
      if (total) {
        questions.push({
          key: 'no-place',
          to: '/inventory?noPlace=true',
          title: total === 1 ? '1 item has no place' : `${total} items have no place`,
          detail: unplaced!.items[0]!.name,
          Icon: PlaceOutlinedIcon,
        });
      }
      const open = alerts?.items ?? [];
      const due = open.slice(0, ALERTS_SHOWN).map(alertEntry);
      const rest = open.slice(ALERTS_SHOWN);
      for (const kind of ['expired', 'expiring', 'low'] as const) {
        const count = rest.filter((alert) => alert.kind === kind).length;
        if (!count) continue;
        due.push({
          key: `more-${kind}`,
          to: kind === 'low' ? '/inventory?low=true' : `/inventory?expiringWithinDays=${alerts!.daysBefore + 1}`,
          title: `${count} ${MORE[kind]}`,
          detail: 'Open the list',
          Icon: kind === 'low' ? Inventory2OutlinedIcon : AccessTimeIcon,
        });
      }
      setEntries([...due, ...questions]);
    });
    return () => {
      current = false;
    };
  }, [api, capture, read, version]);

  return (
    <Paper variant="outlined" component="section" aria-label="Needs attention" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', pb: 1.5 }}>
        <Typography variant="h6" component="h2">
          Needs attention
        </Typography>
        {Boolean(entries?.length) && <Chip size="small" color="warning" variant="outlined" label={entries!.length} />}
      </Box>
      <Divider />
      {entries?.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Nothing needs you.
        </Typography>
      )}
      <List disablePadding>
        {entries?.map(({ key, to, title, detail, Icon }) => (
          <ListItemButton key={key} component={RouterLink} to={to} divider sx={{ px: 0, gap: 2, minHeight: 64 }}>
            <Box sx={(theme) => ({ width: 48, height: 48, borderRadius: 2, display: 'grid', placeItems: 'center', flexShrink: 0, color: 'warning.main', bgcolor: alpha(theme.palette.warning.main, 0.18) })}>
              <Icon aria-hidden />
            </Box>
            <ListItemText primary={title} secondary={detail} slotProps={{ primary: { sx: { fontWeight: 600 } } }} sx={{ overflowWrap: 'anywhere' }} />
          </ListItemButton>
        ))}
      </List>
    </Paper>
  );
}
