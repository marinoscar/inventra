import { useId, type FormEvent, type ReactNode } from 'react';
import { Alert, Box, Button, Dialog, Drawer, Stack, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';

export interface ActionDialogProps {
  title: string;
  submitLabel: string;
  submitIcon: ReactNode;
  /** The form cannot be sent yet. */
  incomplete?: boolean;
  saving: boolean;
  failure?: string;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}

/** The frame of every action form: a dialog on a desktop, a sheet from the bottom on a phone. */
export function ActionDialog({ title, submitLabel, submitIcon, incomplete, saving, failure, onSubmit, onClose, children }: ActionDialogProps) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const titleId = useId();

  const form = (
    <Box
      component="form"
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!incomplete && !saving) onSubmit();
      }}
      sx={{ p: { xs: 2, sm: 3 } }}
    >
      <Stack spacing={2}>
        <Typography id={titleId} variant="h6" component="h2" sx={{ overflowWrap: 'anywhere' }}>
          {title}
        </Typography>
        {failure && <Alert severity="error">{failure}</Alert>}
        {children}
        <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
          <Button color="inherit" onClick={onClose} sx={{ minHeight: 44 }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" startIcon={submitIcon} disabled={incomplete || saving} sx={{ minHeight: 44 }}>
            {submitLabel}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );

  return phone ? (
    <Drawer
      anchor="bottom"
      open
      onClose={onClose}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': titleId,
          sx: { borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '92dvh' },
        },
      }}
    >
      {form}
    </Drawer>
  ) : (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby={titleId}>
      {form}
    </Dialog>
  );
}
