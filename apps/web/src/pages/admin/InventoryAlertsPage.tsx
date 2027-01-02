// `/admin/settings/inventory-alerts`: the `inventoryAlerts` system settings.
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Box, Button, CircularProgress, Container, Stack, TextField, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useSystemSettings } from '@marinoscar/platform-web/settings/headless';

interface Settings {
  version: number;
  inventoryAlerts: { daysBefore: number; hour: number };
}

const whole = (text: string, min: number, max: number) => /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;

export function InventoryAlertsPage() {
  const { api, viewer } = usePlatformHost();
  const canWrite = viewer.hasPermission('system_settings:write');
  const { settings, isLoading, error, isSaving, updateSettings, refresh } = useSystemSettings<Settings>({ api });
  const [days, setDays] = useState('');
  const [hour, setHour] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setDays(String(settings.inventoryAlerts.daysBefore));
    setHour(String(settings.inventoryAlerts.hour));
  }, [settings]);

  const daysOk = whole(days, 1, 90);
  const hourOk = whole(hour, 0, 23);

  const save = (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    // A failure is shown from the hook's `error`.
    void updateSettings({ inventoryAlerts: { daysBefore: Number(days), hour: Number(hour) } })
      .then(() => setSaved(true))
      .catch(() => undefined);
  };

  return (
    <Container maxWidth="sm" sx={{ py: 3 }}>
      <Typography variant="h4" component="h1">
        Inventory alerts
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        When to say that something expires or runs low.
      </Typography>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => void refresh()}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {isLoading && <CircularProgress aria-label="Loading" />}
      {settings && (
        <Box component="form" onSubmit={save} noValidate>
          <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
            <TextField
              label="Days before expiry"
              value={days}
              onChange={(event) => setDays(event.target.value)}
              error={!daysOk}
              helperText="1 to 90. You are also told on the day and the day after."
              disabled={!canWrite}
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            />
            <TextField
              label="Hour of day"
              value={hour}
              onChange={(event) => setHour(event.target.value)}
              error={!hourOk}
              helperText="0 to 23, in each property's time zone."
              disabled={!canWrite}
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            />
            {canWrite && (
              <Button type="submit" variant="contained" disabled={!daysOk || !hourOk || isSaving} sx={{ minHeight: 44 }}>
                Save
              </Button>
            )}
            {saved && <Alert severity="success">Saved.</Alert>}
          </Stack>
        </Box>
      )}
    </Container>
  );
}
