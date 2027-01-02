import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, CircularProgress, Container, Divider, Stack, TextField, Typography } from '@mui/material';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import PowerOutlinedIcon from '@mui/icons-material/PowerOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';

/** One of the caller's grants, as `GET /api/oauth/grants` answers it. */
export interface Grant {
  id: string;
  client: { name: string };
  resource: { id: string | null };
  scopes: { id: string }[];
  createdAt: string;
  lastUsedAt: string | null;
}

const CAN = [
  ['Find and answer', 'Where things are, how many, where you bought them'],
  ['Move a thing right away', 'When you ask, and only one thing and one place fit. You can undo it'],
  ['Suggest everything else', 'Adding, editing and using up wait for you to confirm in Inventra'],
] as const;

function used(at: string | null): string {
  if (!at) return 'Not used yet.';
  const day = new Date(at);
  if (day.toDateString() === new Date().toDateString()) return 'Used today.';
  return `Used ${day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.`;
}

/** Where other assistants connect, which ones have, and Disconnect. The API decides everything. */
export function ConnectedAssistantsPage() {
  const { api } = usePlatformHost();
  const address = `${window.location.origin}/api/mcp`;
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setGrants((await api.get<Grant[]>('/oauth/grants')).filter((grant) => grant.resource.id === 'mcp'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load what is connected');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const disconnect = async (id: string) => {
    try {
      await api.delete(`/oauth/grants/${id}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not disconnect');
    }
  };

  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Typography variant="h4" component="h1">
        Connected assistants
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Use your inventory from Claude, ChatGPT or another assistant.
      </Typography>
      <Stack spacing={2}>
        <Card variant="outlined">
          <CardContent>
            <Typography variant="h6" component="h2">
              Connect an assistant
            </Typography>
            <Typography color="text.secondary" sx={{ my: 1 }}>
              Add this address as a connector in the assistant, then sign in and choose what it may do.
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <TextField label="Address" value={address} fullWidth slotProps={{ input: { readOnly: true } }} />
              <Button
                variant="contained"
                startIcon={<ContentCopyOutlinedIcon />}
                sx={{ minHeight: 44 }}
                onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </Stack>
          </CardContent>
        </Card>

        <Card variant="outlined">
          <CardContent>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Typography variant="h6" component="h2">
                Connected
              </Typography>
              <Typography color="text.secondary">{grants?.length ?? ''}</Typography>
            </Stack>
            {error && (
              <Alert severity="error" action={<Button color="inherit" onClick={() => void load()}>Retry</Button>}>
                {error}
              </Alert>
            )}
            {!grants && !error && <CircularProgress aria-label="Loading" />}
            {grants?.length === 0 && <Typography color="text.secondary">Nothing is connected. Start with the address above.</Typography>}
            {grants?.map((grant) => (
              <Box key={grant.id}>
                <Divider sx={{ my: 1.5 }} />
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                  <PowerOutlinedIcon color="primary" />
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography>{grant.client.name}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {grant.scopes.some((scope) => scope.id === 'inventory:write') ? 'Find things, move them and suggest changes.' : 'Find things only.'}{' '}
                      {used(grant.lastUsedAt)}
                    </Typography>
                  </Box>
                  <Button variant="outlined" color="inherit" sx={{ minHeight: 44 }} aria-label={`Disconnect ${grant.client.name}`} onClick={() => void disconnect(grant.id)}>
                    Disconnect
                  </Button>
                </Stack>
              </Box>
            ))}
          </CardContent>
        </Card>

        <Card variant="outlined">
          <CardContent>
            <Typography variant="h6" component="h2">
              What an assistant can do
            </Typography>
            {CAN.map(([title, text]) => (
              <Box key={title}>
                <Divider sx={{ my: 1.5 }} />
                <Typography>{title}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {text}
                </Typography>
              </Box>
            ))}
          </CardContent>
        </Card>
      </Stack>
    </Container>
  );
}
