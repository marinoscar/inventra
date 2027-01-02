// What the person has typed into the rows and not saved.
import { useState } from 'react';

import type { Proposal } from '../api';
import { draftOf, hasChanges, type Draft } from '../draft';

/** What was typed for one row. */
interface Edits {
  /** Only the values that differ from the server's, so a later change there is not typed over. */
  changes: Partial<Draft>;
  /** The person chose "Something else": saving is the answer. */
  other: boolean;
}

const differing = (proposal: Proposal, draft: Draft): Partial<Draft> => {
  const server = draftOf(proposal);
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(server[key as keyof Draft])));
};

export function useDrafts() {
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  /** The row whose fields are shown. Closing it keeps what was typed. */
  const [openId, setOpenId] = useState<string | null>(null);

  const draftFor = (proposal: Proposal): Draft => ({ ...draftOf(proposal), ...edits[proposal.id]?.changes });
  const dirty = (proposal: Proposal) => Boolean(edits[proposal.id]) && hasChanges(proposal, draftFor(proposal));
  const answering = (proposal: Proposal) => Boolean(edits[proposal.id]?.other);
  /** Shows the fields of a row; `other`: what is saved answers its question. */
  const startEditing = (proposal: Proposal, other = false) => {
    setOpenId(proposal.id);
    setEdits((all) => ({ ...all, [proposal.id]: { changes: all[proposal.id]?.changes ?? {}, other: other || Boolean(all[proposal.id]?.other) } }));
  };
  const change = (proposal: Proposal, draft: Draft) =>
    setEdits((all) => ({ ...all, [proposal.id]: { changes: differing(proposal, draft), other: Boolean(all[proposal.id]?.other) } }));
  /** What was typed for rows that are gone or decided. */
  const drop = (proposalIds: readonly string[]) =>
    setEdits((all) => Object.fromEntries(Object.entries(all).filter(([each]) => !proposalIds.includes(each))));
  const forget = (proposalId: string) => {
    drop([proposalId]);
    setOpenId((now) => (now === proposalId ? null : now));
  };

  return { openId, setOpenId, draftFor, dirty, answering, startEditing, change, drop, forget };
}

export type Drafts = ReturnType<typeof useDrafts>;
