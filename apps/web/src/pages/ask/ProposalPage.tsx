import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, CardContent, CircularProgress, Container, Stack, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useParams } from 'react-router-dom';

/** A proposal, as `GET /api/proposed-changes/:id` answers it. */
export interface Proposal {
  id: string;
  status: 'open' | 'confirmed' | 'dismissed' | 'expired';
  changes: {
    index: number;
    command: { type: string; input?: { quantity?: number; countedQuantity?: number; name?: string } };
    subject: { name: string | null };
    places?: { from?: string[]; to?: string[] };
    problem?: string;
  }[];
}

const WHAT: Record<string, string> = {
  'item.create': 'Add',
  'property.create': 'Add property',
  'place.create': 'Add place',
  'product.update': 'Edit',
  'asset.update': 'Edit',
  'place.update': 'Edit place',
  'evidence.link': 'Attach a file to',
  'picture.main': 'Set the picture of',
  'movement.receive': 'Receive',
  'movement.use': 'Use',
  'movement.move': 'Move',
  'movement.adjust': 'Count',
  'movement.dispose': 'Dispose of',
};
const ENDED = { confirmed: 'Done. The changes were made.', dismissed: 'Dismissed. Nothing changed.', expired: 'This proposal expired. Ask again.' };

function line({ command, subject, places }: Proposal['changes'][number]): string {
  const quantity = command.input?.quantity ?? command.input?.countedQuantity;
  const parts = [`${WHAT[command.type] ?? command.type} ${subject.name ?? command.input?.name ?? ''}`.trim()];
  if (quantity !== undefined) parts.push(String(quantity));
  if (places?.from) parts.push(`from ${places.from.join(' / ')}`);
  if (places?.to) parts.push(`to ${places.to.join(' / ')}`);
  return parts.join(', ');
}

/** Where a proposal's link leads: its changes, to confirm or dismiss. */
export function ProposalPage() {
  const { id } = useParams();
  const { api } = usePlatformHost();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setProposal(await api.get<Proposal>(`/proposed-changes/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the proposal');
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: 'confirm' | 'dismiss') => {
    setBusy(true);
    setError(null);
    try {
      setProposal(await api.post<Proposal>(`/proposed-changes/${id}/${action}`));
    } catch (e) {
      // Stock may have changed: show the new before and after, and ask again.
      setError(e instanceof Error ? e.message : 'That could not be done');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        Confirm changes
      </Typography>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} action={!proposal && <Button color="inherit" onClick={() => { setError(null); void load(); }}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {!proposal && !error && <CircularProgress aria-label="Loading" />}
      {proposal && (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={1}>
              {proposal.changes.map((change) => (
                <div key={change.index}>
                  <Typography>{line(change)}</Typography>
                  {change.problem && <Alert severity="warning">This cannot be made as it is ({change.problem}).</Alert>}
                </div>
              ))}
              {proposal.status === 'open' ? (
                <Stack direction="row" spacing={1} sx={{ pt: 1 }}>
                  <Button variant="contained" sx={{ minHeight: 44 }} disabled={busy} onClick={() => void act('confirm')}>
                    Confirm
                  </Button>
                  <Button variant="outlined" color="inherit" sx={{ minHeight: 44 }} disabled={busy} onClick={() => void act('dismiss')}>
                    Dismiss
                  </Button>
                </Stack>
              ) : (
                <Alert severity={proposal.status === 'confirmed' ? 'success' : 'info'}>{ENDED[proposal.status]}</Alert>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Container>
  );
}
