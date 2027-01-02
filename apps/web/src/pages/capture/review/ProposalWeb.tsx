// The web details of one proposal, ticked and chosen through the server.
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { errorMessage } from '../../properties/errors';
import { setProposalWeb, type Proposal } from '../api';
import { WebDetails } from '../WebDetails';
import type { ReviewState } from './useReview';

export function ProposalWeb({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  const { api } = usePlatformHost();
  if (!proposal.web) return null;
  const send = (body: Parameters<typeof setProposalWeb>[2]) =>
    void setProposalWeb(api, proposal.id, body)
      .then(r.show)
      .catch((error: unknown) => r.setFailure(errorMessage(error)));
  return <WebDetails web={proposal.web} disabled={r.busy} onChoose={(choice) => send({ choice })} onTick={(field, ticked) => send({ picks: { [field]: ticked } })} />;
}
