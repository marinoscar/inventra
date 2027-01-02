// Where a proposal's link leads (an assistant over MCP gives it): the same card
// as the Ask screen, to confirm, edit or dismiss.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, CircularProgress, Container, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useParams } from 'react-router-dom';

import { getProposal, type Proposal } from './api';
import { ProposedChangesCard } from './ProposedChangesCard';

export function ProposalPage() {
  const { id = '' } = useParams();
  const { api } = usePlatformHost();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setProposal(await getProposal(api, id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the proposal');
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        Confirm changes
      </Typography>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => void load()}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {!proposal && !error && <CircularProgress aria-label="Loading" />}
      {/* The card keeps its own state after this first load. */}
      {proposal && <ProposedChangesCard key={proposal.id} proposal={proposal} onChanged={() => undefined} />}
    </Container>
  );
}
