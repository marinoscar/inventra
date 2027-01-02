// "Moved the cordless drill" with Undo: what really happened, and taking it back.
import { useRef, useState } from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import UndoIcon from '@mui/icons-material/Undo';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { newKey, undoMovement, undoRefusal } from '../inventory/movementApi';

export const panel = { p: { xs: 2, sm: 2.5 }, borderRadius: 3, bgcolor: 'action.hover' } as const;

export function DoneRow({ title, detail, movementIds, onChanged }: { title: string; detail?: string; movementIds: string[]; onChanged: () => void }) {
  const { api, viewer } = usePlatformHost();
  const [state, setState] = useState<'done' | 'busy' | 'undone'>('done');
  const [failure, setFailure] = useState<string | null>(null);
  /** One key per movement, so a second try records nothing twice. */
  const keys = useRef(new Map<string, string>());
  const taken = useRef(new Set<string>());

  const undo = async () => {
    setState('busy');
    setFailure(null);
    try {
      for (const id of [...movementIds].reverse()) {
        if (taken.current.has(id)) continue;
        if (!keys.current.has(id)) keys.current.set(id, newKey());
        await undoMovement(api, id, keys.current.get(id)!);
        taken.current.add(id);
      }
      setState('undone');
      onChanged();
    } catch (error) {
      setFailure(undoRefusal(error));
      setState('done');
    }
  };

  return (
    <Paper elevation={0} sx={{ ...panel, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
      <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: 'action.selected', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <CheckIcon color="primary" aria-hidden />
      </Box>
      <Box sx={{ flex: 1, minWidth: 120, overflowWrap: 'anywhere' }}>
        <Typography sx={{ fontWeight: 700 }}>{state === 'undone' ? `Undone: ${title}` : title}</Typography>
        {detail && (
          <Typography variant="body2" color="text.secondary">
            {detail}
          </Typography>
        )}
        {failure && (
          <Typography variant="body2" color="error" role="alert">
            {failure}
          </Typography>
        )}
      </Box>
      {state !== 'undone' && movementIds.length > 0 && viewer.hasPermission('inventory:write') && (
        <Button variant="outlined" color="inherit" startIcon={<UndoIcon />} disabled={state === 'busy'} onClick={() => void undo()} sx={{ minHeight: 44 }}>
          Undo
        </Button>
      )}
    </Paper>
  );
}
