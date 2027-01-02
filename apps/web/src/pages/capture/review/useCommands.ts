// What the person does to a capture. Each command is sent to the server, which
// holds the state; a refusal is said, and the capture shown as it is now.
import { useCallback, useEffect, useRef, useState } from 'react';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { newKey } from '../../inventory/movementApi';
import { saveErrors, type FieldErrors } from '../../inventory/itemApi';
import { errorMessage } from '../../properties/errors';
import {
  acceptProposals,
  changeProposals,
  answerBought,
  decideAlreadyHere,
  dismissFailed,
  getCapture,
  movePhoto,
  rejectProposal,
  retryCapture,
  setCapturePlace,
  setCapturePurpose,
  undoAccept,
  updateProposal,
  type BulkChange,
  type Capture,
  type HereAction,
  type Proposal,
  type ProposalPatch,
} from '../api';
import { count, isArchived, isOpen, isWorking } from '../display';
import { patchOf } from '../draft';
import { rememberPlace } from '../usePlaces';
import type { WhereValue } from '../WhereField';
import type { Drafts } from './useDrafts';
import type { Accepted } from './useReturnToPlace';
import type { Selection } from './useSelection';

/** How long a typed place rests before it is saved. */
const PLACE_SAVE_MS = 500;

/** What was done with one that is already here, said after. */
const DECIDED: Record<HereAction, (proposal: Proposal) => string> = {
  keep_photos: (p) => `The new photos are kept with ${p.alreadyHere!.productName}.`,
  another: (p) => `${p.name} is another one. It is ready to add.`,
  set_count: (p) => `${p.alreadyHere!.productName} now counts ${p.alreadyHere!.seen}.`,
  add_more: (p) => `${p.alreadyHere!.toAdd} more of ${p.alreadyHere!.productName} added.`,
  leave: (p) => `${p.alreadyHere!.productName} was left as it is.`,
};

/** Refusals after which the screen is no longer how things are, so it is read again. */
const STALE = new Set([
  'PROPOSAL_STATE',
  'CAPTURE_STATE',
  'PRODUCT_ARCHIVED',
  'PHOTOS_BEING_READ',
  'ALREADY_HERE',
  'NOT_ALREADY_HERE',
  'ALREADY_HERE_CHANGED',
  'CAPTURE_NOT_COUNTED',
  'CAPTURE_STILL_LOOKING',
  'BOUGHT_BEFORE',
  'BOUGHT_BEFORE_CHANGED',
]);

const JOINED = 'Something here was joined with another thing or removed. This is how it is now.';

export function useCommands({
  capture,
  show,
  open,
  selection,
  drafts,
  onAdded,
}: {
  capture: Capture;
  show: (capture: Capture) => void;
  open: Proposal[];
  selection: Selection;
  drafts: Drafts;
  onAdded: (accepted: Accepted) => void;
}) {
  const { api } = usePlatformHost();
  const id = capture.id;
  const { setSelected, setPhotoId, setMoving, see } = selection;
  const { draftFor, dirty, answering, drop, forget, setOpenId, startEditing } = drafts;

  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  /** Why the server would not take a row, by proposal. */
  const [marked, setMarked] = useState<Record<string, string>>({});
  const [where, setWhere] = useState<WhereValue | null>(null);
  const keys = useRef<{ of: string; key: string } | null>(null);
  /** One key per thing and answer, until the server has answered it. */
  const hereKeys = useRef(new Map<string, string>());
  /** The place typed and not yet sent, and the request that sends it. */
  const placeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const placeSending = useRef<Promise<void>>(Promise.resolve());

  const place: WhereValue = where ?? { placeId: capture.placeId, unresolved: false };

  const savePlace = useCallback(
    (placeId: string | null) => {
      rememberPlace(placeId);
      const sent = setCapturePlace(api, id, placeId).then(show);
      placeSending.current = sent.catch(() => undefined);
      return sent;
    },
    [api, id, show],
  );

  // "Put them in" is kept by the server, so leaving and coming back keeps it.
  const unsentPlace = where && !where.unresolved && where.placeId !== capture.placeId ? where.placeId : undefined;
  useEffect(() => {
    if (unsentPlace === undefined) return;
    placeTimer.current = setTimeout(() => {
      placeTimer.current = undefined;
      savePlace(unsentPlace).catch((e: unknown) => setFailure(errorMessage(e)));
    }, PLACE_SAVE_MS);
    return () => clearTimeout(placeTimer.current);
  }, [unsentPlace, savePlace]);

  /** Marks the rows an error is about, when it says which. */
  const mark = (e: unknown, now: Capture, message: string) => {
    if (!isPlatformApiError(e)) return;
    const details = (e.details ?? {}) as { proposalId?: string; productId?: string; placeId?: string };
    const about = now.proposals.filter(
      (each) =>
        isOpen(each) &&
        (details.proposalId
          ? each.id === details.proposalId
          : details.productId
            ? each.productId === details.productId
            : details.placeId
              ? each.placeId === details.placeId
              : e.code === 'PRODUCT_ARCHIVED' && isArchived(each)),
    );
    setMarked(Object.fromEntries(about.map((each) => [each.id, message])));
    if (about[0]) setSelected(about[0].id);
  };

  /** A refused change: what is wrong, and the capture as it is now. */
  const refused = async (e: unknown, proposalIds: string[] = []) => {
    const code = isPlatformApiError(e) ? e.code : undefined;
    // One of them is not there: a group that finished may have joined it with another.
    const missing = isPlatformApiError(e) && e.status === 404 && proposalIds.length > 0;
    if (missing || (code !== undefined && STALE.has(code))) {
      const now = await getCapture(api, id).catch(() => null);
      if (now) show(now);
      const gone = now ? proposalIds.filter((each) => !now.proposals.some((found) => found.id === each)) : [];
      const decided = proposalIds.filter((each) => now?.proposals.some((found) => found.id === each && !isOpen(found)));
      drop([...gone, ...decided]);
      const meanwhile = code === 'ALREADY_HERE' ? 'One of these is already here now, so nothing was added. It is under Already here.' : null;
      setFailure(gone.length ? JOINED : decided.length ? 'Someone else already decided this one. This is how it is now.' : (meanwhile ?? errorMessage(e)));
      mark(e, now ?? capture, errorMessage(e));
      return gone;
    }
    const { fields, message } = saveErrors(e);
    setFieldErrors(fields);
    const listed = Object.entries(fields)
      .map(([path, text]) => `${path}: ${text}`)
      .join('. ');
    const text = message ?? (listed || errorMessage(e));
    setFailure(text);
    mark(e, capture, text);
    return [];
  };

  const clear = () => {
    setFailure(null);
    setNotice(null);
    setFieldErrors({});
    setMarked({});
  };

  /** Runs one change; the capture after it, or null when the server refused. */
  const run = async (work: () => Promise<Capture>, proposalIds: string[] = []) => {
    setBusy(true);
    clear();
    let after: Capture | null = null;
    try {
      after = await work();
      show(after);
    } catch (e) {
      await refused(e, proposalIds);
    }
    setBusy(false);
    return after;
  };

  const edit = (proposal: Proposal, other = false) => {
    setFieldErrors({});
    setSelected(proposal.id);
    startEditing(proposal, other);
  };

  const save = async (proposal: Proposal) => {
    const patch: ProposalPatch = { ...patchOf(proposal, draftFor(proposal)), ...(answering(proposal) ? { answer: { other: true } as const } : {}) };
    if (Object.keys(patch).length === 0) return forget(proposal.id);
    if (await run(() => updateProposal(api, proposal.id, patch), [proposal.id])) {
      forget(proposal.id);
      setNotice('Saved.');
    }
  };

  /**
   * What is still being typed is saved first, so the server keeps it when items
   * are read again, joined, changed or added. An answer not yet given stays on its row.
   */
  const saveDrafts = async (saving: (proposalId: string | null) => void) => {
    for (const proposal of open) {
      if (answering(proposal) || !dirty(proposal)) continue;
      saving(proposal.id);
      show(await updateProposal(api, proposal.id, patchOf(proposal, draftFor(proposal))));
      forget(proposal.id);
    }
    saving(null);
  };

  /**
   * What the person's own change made, such as a second item of two, is ticked
   * like the rest. While photos are still read it may as well be news, and is offered.
   */
  const own = (after: Capture) => {
    if (!isWorking(after)) see(after.proposals.filter((each) => !capture.proposals.some((before) => before.id === each.id)).map((each) => each.id));
  };

  /** Answers the question. The capture after it: the same thing may ask its next one. */
  const answer = async (proposal: Proposal, optionId: string) => {
    const choice = proposal.question?.kind === 'choice';
    const work = async () => {
      // A question about photos may join or split items.
      if (!choice) await saveDrafts(() => undefined);
      return updateProposal(api, proposal.id, { answer: { optionId } });
    };
    const after = await run(work, [proposal.id]);
    if (after) {
      own(after);
      const asks = after.proposals.some((each) => each.id === proposal.id && each.question);
      setNotice(choice && !asks ? `${proposal.name} is ready to add.` : 'Answered.');
    }
    return after;
  };

  const move = async (photo: string, input: { proposalIds: string[]; somethingElse?: boolean }) => {
    const work = async () => {
      await saveDrafts(() => undefined);
      return movePhoto(api, id, photo, input);
    };
    const after = await run(work, open.map((each) => each.id));
    if (after) {
      own(after);
      setMoving(null);
      setSelected(null);
      setPhotoId(null);
      setNotice(input.proposalIds.length || input.somethingElse ? 'Photo moved.' : 'Photo removed.');
    }
  };

  const different = async (proposal: Proposal) => {
    if (await run(() => updateProposal(api, proposal.id, { productId: null }), [proposal.id])) setNotice(`${proposal.name} will be added as a new item.`);
  };

  const reject = async (proposal: Proposal) => {
    const done = Boolean(await run(() => rejectProposal(api, proposal.id), [proposal.id]));
    if (done) {
      forget(proposal.id);
      setNotice(`${proposal.name} will not be added.`);
    }
    return done;
  };

  /** The same change to all of these at once. */
  const bulk = async (ids: string[], value: BulkChange) => {
    const work = async () => {
      await saveDrafts(() => undefined);
      return changeProposals(api, id, ids, value);
    };
    const done = Boolean(await run(work, ids));
    if (done) {
      const things = count(ids.length, 'thing', 'things');
      setNotice('reject' in value ? `${things} will not be added.` : `${things} changed.`);
      if ('reject' in value) drop(ids);
    }
    return done;
  };

  /** The place goes first: a save still waiting is sent now, one on its way is waited for. */
  const placeSaved = async () => {
    if (placeTimer.current !== undefined && unsentPlace !== undefined) {
      clearTimeout(placeTimer.current);
      placeTimer.current = undefined;
      await savePlace(unsentPlace);
    } else await placeSending.current;
  };

  /** Adds these, all or none; true when the server added them. */
  const add = async (ids: string[]) => {
    setBusy(true);
    clear();
    let saving: string | null = null;
    let added = false;
    try {
      await placeSaved();
      await saveDrafts((proposalId) => {
        saving = proposalId;
      });
      setOpenId(null);
      const input = { proposalIds: ids, placeId: place.placeId };
      // The same change sent again keeps its key, so a lost answer adds nothing twice.
      const of = JSON.stringify(input);
      if (keys.current?.of !== of) keys.current = { of, key: newKey() };
      const done = await acceptProposals(api, id, input, keys.current.key);
      keys.current = null;
      rememberPlace(place.placeId);
      setWhere(null);
      setSelected(null);
      show(done.capture);
      added = true;
      onAdded({ capture: done.capture, acceptId: done.accept.id, title: `Added ${count(done.accept.items.length, 'thing', 'things')}`, placeId: input.placeId });
    } catch (e) {
      // An answer was received, so a changed retry is a new change.
      if (isPlatformApiError(e) && e.status < 500) keys.current = null;
      const gone = await refused(e, saving ? [saving] : ids);
      if (saving && !gone.includes(saving)) {
        setMarked({ [saving]: errorMessage(e) });
        setSelected(saving);
        setOpenId(saving);
      }
    }
    setBusy(false);
    return added;
  };

  /** What the person says about a thing that is already here. */
  const decide = async (proposal: Proposal, action: HereAction) => {
    const here = proposal.alreadyHere!;
    const quantity = action === 'set_count' ? here.seen : action === 'add_more' ? here.toAdd : undefined;
    const of = `${proposal.id}:${action}:${quantity ?? ''}`;
    const key = hereKeys.current.get(of) ?? newKey();
    hereKeys.current.set(of, key);
    const work = async () => {
      // "Already here" is about the place now shown.
      await placeSaved();
      try {
        const after = await decideAlreadyHere(api, proposal.id, { action, ...(quantity === undefined ? {} : { quantity }) }, key);
        hereKeys.current.delete(of);
        return after;
      } catch (e) {
        // An answer was received, so the next press is a new change.
        if (isPlatformApiError(e) && e.status < 500) hereKeys.current.delete(of);
        throw e;
      }
    };
    const after = await run(work, [proposal.id]);
    if (!after) return;
    setNotice(DECIDED[action](proposal));
    // The record of this press, which Undo on the place's page takes back.
    const made = [...after.accepts].reverse().find((each) => !each.undoneAt && each.action === action && each.proposalIds.includes(proposal.id));
    if (made) onAdded({ capture: after, acceptId: made.id, title: DECIDED[action](proposal).replace(/\.$/, ''), placeId: place.placeId });
  };

  /** "Are these the ones you bought?" */
  const sayBought = async (proposal: Proposal, answer: 'here' | 'more', purchaseId?: string | null) => {
    const quantity = answer === 'here' ? proposal.boughtBefore!.move : proposal.quantity;
    const of = `${proposal.id}:bought:${answer}:${quantity}:${purchaseId ?? ''}`;
    const key = hereKeys.current.get(of) ?? newKey();
    hereKeys.current.set(of, key);
    const work = async () => {
      await placeSaved();
      try {
        const after = await answerBought(api, proposal.id, { answer, quantity, ...(answer === 'here' ? { purchaseId } : {}) }, key);
        hereKeys.current.delete(of);
        return after;
      } catch (e) {
        if (isPlatformApiError(e) && e.status < 500) hereKeys.current.delete(of);
        throw e;
      }
    };
    if (await run(work, [proposal.id])) setNotice(answer === 'here' ? `${quantity} put here.` : `${quantity} more added.`);
  };

  const undo = async (acceptId: string) => {
    if (await run(() => undoAccept(api, id, acceptId))) setNotice('Undone. Nothing of that was kept.');
  };

  return {
    place,
    setWhere,
    busy,
    failure,
    setFailure,
    notice,
    fieldErrors,
    marked,
    edit,
    save,
    answer,
    different,
    reject,
    move,
    bulk,
    add,
    decide,
    sayBought,
    undo,
    retry: () => run(() => retryCapture(api, id)),
    dismissFailed: () => run(() => dismissFailed(api, id)),
    recordAsPlace: () => run(() => setCapturePurpose(api, id, 'place')),
  };
}
