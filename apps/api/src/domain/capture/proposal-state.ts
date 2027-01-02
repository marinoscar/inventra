/**
 * Every change of state a proposal can make, in one table. Anything not in it is
 * 409 `PROPOSAL_STATE`.
 */
export const PROPOSAL_STATUSES = ['ready', 'needs_answer', 'accepted', 'rejected'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** Statuses that still wait for a person. */
export const OPEN_STATUSES = ['ready', 'needs_answer'] as const satisfies readonly ProposalStatus[];

export const PROPOSAL_TRANSITIONS = {
  /** Correcting a value keeps the state: only an answer resolves a question. */
  edit: { ready: 'ready', needs_answer: 'needs_answer' },
  answer: { needs_answer: 'ready' },
  /** Matching (#34) may raise a question about a proposal that was ready. */
  ask: { ready: 'needs_answer', needs_answer: 'needs_answer' },
  /** And takes it back when the change leaves nothing to ask. */
  withdraw: { needs_answer: 'ready' },
  accept: { ready: 'accepted' },
  reject: { ready: 'rejected', needs_answer: 'rejected' },
  /** Already here: the photos are kept, or the count is set, without an `accept`. */
  keep: { ready: 'accepted', needs_answer: 'accepted' },
  /**
   * Undo brings back what a command with an accept record closed (an accept, or
   * "Leave it", which rejects). A plain rejection has no record, so it is final.
   */
  undo: { accepted: 'ready', rejected: 'ready' },
} as const satisfies Record<string, Partial<Record<ProposalStatus, ProposalStatus>>>;

export type ProposalAction = keyof typeof PROPOSAL_TRANSITIONS;

/** The state after `action`, or null when it is not allowed from `from`. */
export function nextStatus(from: ProposalStatus, action: ProposalAction): ProposalStatus | null {
  const row: Partial<Record<ProposalStatus, ProposalStatus>> = PROPOSAL_TRANSITIONS[action];
  return row[from] ?? null;
}
