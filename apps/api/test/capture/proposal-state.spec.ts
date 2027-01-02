import { nextStatus, PROPOSAL_STATUSES, PROPOSAL_TRANSITIONS, type ProposalAction, type ProposalStatus } from '../../src/domain/capture/proposal-state';

/** Every allowed change, written out. Everything else is refused. */
const ALLOWED: Record<ProposalAction, Partial<Record<ProposalStatus, ProposalStatus>>> = {
  edit: { ready: 'ready', needs_answer: 'needs_answer' },
  answer: { needs_answer: 'ready' },
  ask: { ready: 'needs_answer', needs_answer: 'needs_answer' },
  withdraw: { needs_answer: 'ready' },
  accept: { ready: 'accepted' },
  reject: { ready: 'rejected', needs_answer: 'rejected' },
  keep: { ready: 'accepted', needs_answer: 'accepted' },
  undo: { accepted: 'ready', rejected: 'ready' },
};

describe('proposal states', () => {
  it('have a row for every action, and only those', () => {
    expect(Object.keys(PROPOSAL_TRANSITIONS).sort()).toEqual(Object.keys(ALLOWED).sort());
  });

  const cases = (Object.keys(ALLOWED) as ProposalAction[]).flatMap((action) =>
    PROPOSAL_STATUSES.map((from) => [action, from, ALLOWED[action][from] ?? null] as const),
  );

  it.each(cases)('%s from %s gives %s', (action, from, to) => {
    expect(nextStatus(from, action)).toBe(to);
  });
});
