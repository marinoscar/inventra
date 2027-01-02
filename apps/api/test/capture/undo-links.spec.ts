// Which evidence links an undo takes back (#120): read once for the whole
// press, however many links there are, and never one another accept relies on.
import { CaptureAcceptService } from '../../src/domain/capture/capture-accept.service';

const item = (linkIds: string[], usedLinkIds: string[] = []) => ({ linkIds, usedLinkIds });

describe('the links an undo removes', () => {
  it('are worked out from one read of the accepts, for 200 items too', async () => {
    const ours = Array.from({ length: 200 }, (_, i) => item([`made-${i}`], i === 0 ? ['earlier', 'by-hand', 'held'] : []));
    const others = [
      // Undone: what it made is still an accept's link.
      { undoneAt: new Date(), result: [item(['earlier'])] },
      { undoneAt: null, result: [item([], ['made-1', 'held'])] },
      { undoneAt: new Date(), result: [item(['held'])] },
      { undoneAt: null, result: { placeId: 'a-place' } },
    ];
    const tx = {
      capturePhoto: { findMany: jest.fn().mockResolvedValue([{ evidenceId: 'photo' }]) },
      captureAccept: { findMany: jest.fn().mockResolvedValue(others) },
    };
    const service = Object.create(CaptureAcceptService.prototype) as {
      ownLinks(tx: unknown, sessionId: string, acceptId: string, items: unknown[]): Promise<string[]>;
    };

    const own = await service.ownLinks(tx, 'session', 'accept', ours);

    expect(tx.captureAccept.findMany).toHaveBeenCalledTimes(1);
    expect(own).toHaveLength(200);
    expect(own).toContain('earlier');
    for (const kept of ['made-1', 'by-hand', 'held']) expect(own).not.toContain(kept);
  });
});
