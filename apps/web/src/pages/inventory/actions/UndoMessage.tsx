import { useRef, useState } from 'react';
import { Box, Button, Paper, Snackbar, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';

export const MESSAGE_MS = 10_000;

/** What a message says after an undo. */
export interface Undone {
  title: string;
  detail?: string;
}

export interface UndoMessageProps {
  title: string;
  detail?: string;
  undoable: boolean;
  /** Takes it back. A try after a failure must not record it twice. */
  onUndo: () => Promise<Undone>;
  /** Why it was not taken back, in words. */
  refusal: (error: unknown) => string;
  onClose: () => void;
}

/** What happened, with Undo, for ten seconds. */
export function UndoMessage({ title, detail, undoable, onUndo, refusal, onClose }: UndoMessageProps) {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [after, setAfter] = useState<(Undone & { undo: boolean }) | null>(null);
  const shown = after ?? { title, detail, undo: undoable };

  const undo = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      setAfter({ ...(await onUndo()), undo: false });
    } catch (e) {
      // Undo stays offered: trying again repeats the same change.
      setAfter({ title: 'Not undone', detail: refusal(e), undo: true });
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
      // Above the phone's bottom bar, and above a screen's fixed button where one sets this.
      sx={{ bottom: { xs: 'var(--inventra-message-bottom, 80px)', md: 24 } }}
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
