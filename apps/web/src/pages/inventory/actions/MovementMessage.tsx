import { useRef, useState } from 'react';
import { Box, Button, Paper, Snackbar, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { newKey, undoMovement, undoRefusal } from '../movementApi';
import type { Recorded } from './types';

export const MESSAGE_MS = 10_000;

/** What happened, with the server's new balance, and Undo for ten seconds. */
export function MovementMessage({ recorded, onUndone, onClose }: { recorded: Recorded; onUndone: () => void; onClose: () => void }) {
  const { api } = usePlatformHost();
  const [key] = useState(newKey);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [after, setAfter] = useState<{ title: string; detail?: string; undo: boolean } | null>(null);
  const { movement } = recorded.result;
  const shown = after ?? { title: recorded.title, detail: recorded.detail, undo: movement.undoable };

  const undo = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const { total } = await undoMovement(api, movement.id, key);
      setAfter({ title: total === null ? 'Undone.' : `Undone. ${total} in total.`, undo: false });
      onUndone();
    } catch (e) {
      // Undo stays offered: trying again sends the same key.
      setAfter({ title: 'Not undone', detail: undoRefusal(e), undo: true });
      sending.current = false;
    }
    setBusy(false);
  };

  return (
    <Snackbar
      // A new text gets its own ten seconds.
      key={shown.title}
      open
      autoHideDuration={busy ? null : MESSAGE_MS}
      onClose={(_, reason) => {
        if (reason !== 'clickaway') onClose();
      }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      // Above the phone's bottom bar.
      sx={{ bottom: { xs: 80, md: 24 } }}
    >
      <Paper role="status" elevation={6} sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 2, borderRadius: 3, width: { xs: '100%', sm: 480 } }}>
        <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: 'action.selected', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <CheckIcon color="primary" aria-hidden />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography sx={{ fontWeight: 600 }}>{shown.title}</Typography>
          {shown.detail && (
            <Typography variant="body2" color="text.secondary">
              {shown.detail}
            </Typography>
          )}
        </Box>
        {shown.undo && (
          <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void undo()} sx={{ minHeight: 44 }}>
            Undo
          </Button>
        )}
      </Paper>
    </Snackbar>
  );
}
