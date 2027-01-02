// What the web says about one line of a document (#61): one short line in the
// list, and the details with their pages when the line is open.
import { useState } from 'react';
import { Alert, Typography } from '@mui/material';

import type { Proposal } from '../api';
import { ProposalWeb } from '../review/ProposalWeb';
import type { ReviewState } from '../review/useReview';
import type { WebFound } from '../WebDetails';

function inShort(web: WebFound): string | null {
  if (web.status === 'waiting') return 'Looking it up on the web';
  if (web.choices.length > 0 && web.choice === null) return 'Found two on the web: open it to say which';
  return web.values.length ? `${web.values.length} found on the web` : null;
}

export function LineLookup({ r, proposal, where }: { r: ReviewState; proposal: Proposal; where: 'row' | 'detail' }) {
  const [failure, setFailure] = useState<string | null>(null);
  if (!proposal.web) return null;
  if (where === 'row') {
    const text = inShort(proposal.web);
    return text ? (
      <Typography variant="body2" color="primary">
        {text}
      </Typography>
    ) : null;
  }
  return (
    <>
      <ProposalWeb r={{ ...r, setFailure }} proposal={proposal} />
      {failure && <Alert severity="error">{failure}</Alert>}
    </>
  );
}
