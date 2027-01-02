// What the person does on the review screens. The server holds the state; this
// keeps only what is typed, ticked or open, and sends each change.
import { useCallback, useEffect, useRef, useState } from 'react';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { newKey } from '../../inventory/movementApi';
import { saveErrors, type FieldErrors } from '../../inventory/itemApi';
import { errorMessage } from '../../properties/errors';
import {
  acceptProposals,
  changeProposals,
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
  type Proposal,
  type ProposalPatch,
} from '../api';
import { count, isAddable, isArchived, isOpen } from '../display';
import { draftOf, hasChanges, patchOf, type Draft } from '../draft';
import { rememberPlace, usePlaces } from '../usePlaces';
import type { WhereValue } from '../WhereField';
import { useLabelPhotos } from './useLabelPhotos';

/** How long a typed place rests before it is saved. */
const PLACE_SAVE_MS = 500;

/** What the person typed for one row and has not saved. */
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

export function useReview(capture: Capture, show: (capture: Capture) => void) {
  const { api, viewer } = usePlatformHost();
  const id = capture.id;
  const places = usePlaces();
  const canAdd = viewer.hasPermission('inventory:write');

  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  /** The row whose fields are shown. Closing it keeps what was typed. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** Why the server would not take a row, by proposal. */
  const [marked, setMarked] = useState<Record<string, string>>({});
  const [where, setWhere] = useState<WhereValue | null>(null);
  /** The photo being moved, and the ready items the person unticked. */
  const [moving, setMoving] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const keys = useRef<{ of: string; key: string } | null>(null);
  /** The place typed and not yet sent, and the request that sends it. */
  const placeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const placeSending = useRef<Promise<void>>(Promise.resolve());

  const proposals = capture.proposals.filter((each) => each.status !== 'rejected');
  const open = proposals.filter(isOpen);
  // The API takes nothing into an archived item, so those wait for the person too.
  const addable = open.filter(isAddable);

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
    if (code === 'PROPOSAL_STATE' || code === 'CAPTURE_STATE' || code === 'PRODUCT_ARCHIVED' || code === 'PHOTOS_BEING_READ') {
      const now = await getCapture(api, id).catch(() => null);
      if (now) show(now);
      const decided = proposalIds.filter((each) => now?.proposals.some((found) => found.id === each && !isOpen(found)));
      setEdits((all) => Object.fromEntries(Object.entries(all).filter(([each]) => !decided.includes(each))));
      setFailure(decided.length ? 'Someone else already decided this one. This is how it is now.' : errorMessage(e));
      mark(e, now ?? capture, errorMessage(e));
      return;
    }
    const { fields, message } = saveErrors(e);
    setFieldErrors(fields);
    const listed = Object.entries(fields)
      .map(([path, text]) => `${path}: ${text}`)
      .join('. ');
    const text = message ?? (listed || errorMessage(e));
    setFailure(text);
    mark(e, capture, text);
  };

  const clear = () => {
    setFailure(null);
    setNotice(null);
    setFieldErrors({});
    setMarked({});
  };

  /** Runs one change; true when the server took it. */
  const run = async (work: () => Promise<Capture>, proposalIds: string[] = []) => {
    setBusy(true);
    clear();
    let done = false;
    try {
      show(await work());
      done = true;
    } catch (e) {
      await refused(e, proposalIds);
    }
    setBusy(false);
    return done;
  };

  const { sendLabel, labelOf } = useLabelPhotos(show);

  const draftFor = (proposal: Proposal): Draft => ({ ...draftOf(proposal), ...edits[proposal.id]?.changes });
  const dirty = (proposal: Proposal) => Boolean(edits[proposal.id]) && hasChanges(proposal, draftFor(proposal));
  const forget = (proposalId: string) => {
    setEdits(({ [proposalId]: _gone, ...rest }) => rest);
    setOpenId((now) => (now === proposalId ? null : now));
  };
  const edit = (proposal: Proposal, other = false) => {
    setFieldErrors({});
    setSelected(proposal.id);
    setOpenId(proposal.id);
    setEdits((all) => ({ ...all, [proposal.id]: { changes: all[proposal.id]?.changes ?? {}, other: other || Boolean(all[proposal.id]?.other) } }));
  };
  const change = (proposal: Proposal, draft: Draft) =>
    setEdits((all) => ({ ...all, [proposal.id]: { changes: differing(proposal, draft), other: Boolean(all[proposal.id]?.other) } }));
  const answering = (proposal: Proposal) => Boolean(edits[proposal.id]?.other);

  const save = async (proposal: Proposal) => {
    const other = edits[proposal.id]?.other;
    const patch: ProposalPatch = { ...patchOf(proposal, draftFor(proposal)), ...(other ? { answer: { other: true } as const } : {}) };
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
      if (edits[proposal.id]?.other || !dirty(proposal)) continue;
      saving(proposal.id);
      show(await updateProposal(api, proposal.id, patchOf(proposal, draftFor(proposal))));
      forget(proposal.id);
    }
    saving(null);
  };

  const answer = async (proposal: Proposal, optionId: string) => {
    const choice = proposal.question?.kind === 'choice';
    const work = async () => {
      // A question about photos may join or split items.
      if (!choice) await saveDrafts(() => undefined);
      return updateProposal(api, proposal.id, { answer: { optionId } });
    };
    const done = await run(work, [proposal.id]);
    if (done) setNotice(choice ? `${proposal.name} is ready to add.` : 'Answered.');
    return done;
  };

  const move = async (photo: string, input: { proposalIds: string[]; somethingElse?: boolean }) => {
    const work = async () => {
      await saveDrafts(() => undefined);
      return movePhoto(api, id, photo, input);
    };
    if (await run(work, open.map((each) => each.id))) {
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
    const done = await run(() => rejectProposal(api, proposal.id), [proposal.id]);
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
    const done = await run(work, ids);
    if (done) {
      const things = count(ids.length, 'thing', 'things');
      setNotice('reject' in value ? `${things} will not be added.` : `${things} changed.`);
      if ('reject' in value) setEdits((all) => Object.fromEntries(Object.entries(all).filter(([each]) => !ids.includes(each))));
    }
    return done;
  };

  /** Adds these, all or none; true when the server added them. */
  const add = async (ids: string[]) => {
    setBusy(true);
    clear();
    let saving: string | null = null;
    let added = false;
    try {
      // The place goes first: a save still waiting is sent now, one on its way is waited for.
      if (placeTimer.current !== undefined && unsentPlace !== undefined) {
        clearTimeout(placeTimer.current);
        placeTimer.current = undefined;
        await savePlace(unsentPlace);
      } else await placeSending.current;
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
    } catch (e) {
      // An answer was received, so a changed retry is a new change.
      if (isPlatformApiError(e) && e.status < 500) keys.current = null;
      await refused(e, saving ? [saving] : ids);
      if (saving) {
        setMarked({ [saving]: errorMessage(e) });
        setSelected(saving);
        setOpenId(saving);
      }
    }
    setBusy(false);
    return added;
  };

  const undo = async (acceptId: string) => {
    if (await run(() => undoAccept(api, id, acceptId))) setNotice('Undone. Nothing of that was kept.');
  };

  return {
    capture,
    show,
    places,
    place,
    setWhere,
    canAdd,
    canPlace: viewer.hasPermission('places:write'),
    busy,
    failure,
    setFailure,
    notice,
    fieldErrors,
    marked,
    proposals,
    open,
    addable,
    skipped,
    setSkipped,
    selected,
    setSelected,
    photoId,
    setPhotoId,
    openId,
    setOpenId,
    moving,
    setMoving,
    draftFor,
    dirty,
    answering,
    edit,
    change,
    forget,
    save,
    answer,
    different,
    reject,
    move,
    bulk,
    add,
    undo,
    sendLabel,
    labelOf,
    retry: () => run(() => retryCapture(api, id)),
    dismissFailed: () => run(() => dismissFailed(api, id)),
    recordAsPlace: () => run(() => setCapturePurpose(api, id, 'place')),
  };
}

export type ReviewState = ReturnType<typeof useReview>;
