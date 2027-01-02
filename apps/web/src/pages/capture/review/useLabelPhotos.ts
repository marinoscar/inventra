// "Photo of the label", and one more photo of an item: sent, linked and read.
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { useUploadQueue, type Evidence } from '../../../uploads/useUploadQueue';
import { errorMessage } from '../../properties/errors';
import { readLabelPhoto, type Capture, type Proposal } from '../api';
import type { LabelState } from '../QuestionCard';

export function useLabelPhotos(show: (capture: Capture) => void) {
  const { api } = usePlatformHost();
  const [labels, setLabels] = useState<Record<string, { itemId: string; sending: boolean; error?: string }>>({});
  const itemOf = useRef(new Map<File, string>());
  const uploads = useUploadQueue({
    onSaved: (evidence: Evidence, file: File) => {
      const proposalId = itemOf.current.get(file);
      itemOf.current.delete(file);
      if (!proposalId) return;
      const done = (error?: string) => setLabels((all) => ({ ...all, [proposalId]: { ...all[proposalId]!, sending: false, error } }));
      readLabelPhoto(api, proposalId, evidence.id).then(
        (next) => {
          show(next);
          done();
        },
        (e: unknown) => done(errorMessage(e)),
      );
    },
  });

  const { add, items: sent, cancel } = uploads;
  const sendLabel = useCallback(
    (proposal: Proposal, file: File) => {
      itemOf.current.set(file, proposal.id);
      const [itemId] = add([file]);
      setLabels((all) => ({ ...all, [proposal.id]: { itemId: itemId!, sending: true } }));
    },
    [add],
  );

  // A photo that did not go up is said on its card and dropped: choosing again is the retry.
  useEffect(() => {
    for (const item of sent.filter((each) => each.status === 'failed')) {
      const message = `The photo was not sent. ${item.error ?? ''}`.trim();
      setLabels((all) =>
        Object.fromEntries(Object.entries(all).map(([key, mine]) => [key, mine.itemId === item.id ? { ...mine, sending: false, error: message } : mine])),
      );
      cancel(item.id);
    }
  }, [sent, cancel]);

  const labelOf = (proposal: Proposal): LabelState => {
    const mine = labels[proposal.id];
    if (mine?.sending) return { state: 'sending' };
    if (mine?.error) return { state: 'failed', message: mine.error };
    return { state: proposal.labelReading };
  };

  return { sendLabel, labelOf };
}
