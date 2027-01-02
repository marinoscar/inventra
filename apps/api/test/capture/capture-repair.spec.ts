// What a read of captures does before showing them: rematching only when the
// catalog can have changed, and one lock per capture, all in one order.
import { CaptureMatching } from '../../src/domain/capture/capture.matching';
import { CaptureRepair } from '../../src/domain/capture/capture.repair';

const proposal = { sessionId: 'a', status: 'ready', productId: null, editedFields: [], question: null, match: null, createdAt: new Date(), photos: [] };

describe('matching again on a read', () => {
  const behind = async (changed: boolean) => {
    const products = { changedSince: jest.fn(async () => changed), matchCandidates: jest.fn(async () => []) };
    const evidence = { linkedSince: jest.fn(async () => false) };
    const tx = { proposal: { findMany: async () => [{ ...proposal, name: 'Invented saw', attributes: {}, extraDetails: [] }] }, matchRejection: { findMany: async () => [] } };
    const matching = new CaptureMatching(products as never, {} as never, evidence as never);
    await matching.behind(tx as never, {});
    return products.matchCandidates;
  };

  it('compares nothing while the catalog is as it was', async () => {
    expect(await behind(false)).not.toHaveBeenCalled();
    expect(await behind(true)).toHaveBeenCalled();
  });
});

describe('locking before a list is shown', () => {
  it('locks each capture that needs it once, all in one order', async () => {
    const locked: string[] = [];
    const tx = {
      $queryRaw: async (_: unknown, id: string) => {
        locked.push(id);
        return [1];
      },
    };
    const matching = {
      staleSessions: async () => new Set<string>(),
      // Both are behind, and `b` is also abandoned: two reasons, one lock.
      behind: async () => [{ id: 'p2', sessionId: 'b' }, { id: 'p1', sessionId: 'a' }],
      run: async () => undefined,
    };
    const recovery = { abandoned: async () => new Map([['b', 'x']]), failAbandonedCapture: async () => true };
    const rows = ['b', 'a'].map((id) => ({ id, purpose: 'items', status: 'processing', placeId: 'garage', proposals: [] }));
    await new CaptureRepair(matching as never, recovery as never).repair(tx as never, rows);
    expect(locked).toEqual(['a', 'b']);
  });
});
