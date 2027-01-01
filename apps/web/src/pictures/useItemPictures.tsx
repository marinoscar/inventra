import { useState, type ReactNode } from 'react';
import { Button, Snackbar } from '@mui/material';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { AdjustFrameDialog } from './AdjustFrameDialog';
import { altText, getEvidence, listEvidence, setMainPicture, type Evidence, type PictureData, type Subject } from './api';
import { PictureViewer } from './PictureViewer';

const said = (e: unknown) => (isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');

export interface ItemPicturesOptions {
  subject: Subject;
  /** The `picture` of the record's response; absent while the API has none. */
  picture: PictureData | null | undefined;
  title: string;
  canWrite: boolean;
  /** Reloads the record after its picture changed. */
  onChanged: () => void | Promise<void>;
  /** Offers, in the viewer, the page of the file shown. */
  onOpenFile?: (evidence: Evidence) => void;
}

/**
 * The pictures of an item screen: `main` is what to show on top (the new choice
 * at once, before the record reloads), `open` starts the viewer, on one record
 * if given, and `element` holds the viewer and its dialogs.
 */
export function useItemPictures({ subject, picture, title, canWrite, onChanged, onOpenFile }: ItemPicturesOptions): {
  main: PictureData | null | undefined;
  open: (evidenceId?: string) => void;
  element: ReactNode;
} {
  const { api } = usePlatformHost();
  const [viewer, setViewer] = useState<{ startId?: string } | null>(null);
  const [items, setItems] = useState<Evidence[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<Evidence | null>(null);
  const [changed, setChanged] = useState<{ previous: Evidence | null } | null>(null);
  // The choice shown until the record, answering with `from` before it, has reloaded.
  const [chosen, setChosen] = useState<{ from: string | undefined; picture: PictureData | null } | null>(null);
  const main = chosen && chosen.from === picture?.evidenceId ? chosen.picture : picture;

  const load = async () => {
    setLoadError(null);
    try {
      const list = await listEvidence(api, subject);
      // A thing without its own main picture shows its product's, which is not in its own list.
      if (main && !list.some((item) => item.id === main.evidenceId)) list.unshift(await getEvidence(api, main.evidenceId));
      setItems(list);
    } catch (e) {
      setLoadError(`The other pictures did not load. ${said(e)}`);
    }
  };

  const open = (startId?: string) => {
    setViewer({ startId });
    setChanged(null);
    setFailure(null);
    void load();
  };

  const owns = (item: Evidence) => item.links.some((link) => link[`${subject.type}Id`] === subject.id && link.isMain);
  const mark = (id: string) =>
    setItems(
      (list) =>
        list?.map((item) => ({
          ...item,
          links: item.links.map((link) => (link[`${subject.type}Id`] === subject.id ? { ...link, isMain: item.id === id } : link)),
        })) ?? null,
    );

  const choose = async (evidence: Evidence, undoing = false) => {
    const previous = items?.find(owns) ?? null;
    const before = { chosen, items };
    setFailure(null);
    setChosen({ from: picture?.evidenceId, picture: evidence.picture });
    mark(evidence.id);
    setChanged(null);
    try {
      await setMainPicture(api, subject, evidence.id);
    } catch (e) {
      setChosen(before.chosen);
      setItems(before.items);
      setFailure(`The main picture did not change. ${said(e)}`);
      return;
    }
    if (!undoing) setChanged({ previous });
    await onChanged();
  };

  const saved = async (evidence: Evidence) => {
    setAdjusting(null);
    setItems((list) => list?.map((item) => (item.id === evidence.id ? evidence : item)) ?? null);
    if (evidence.id === main?.evidenceId) setChosen({ from: picture?.evidenceId, picture: evidence.picture });
    await onChanged();
  };

  const undo = changed?.previous ? () => void choose(changed.previous!, true) : null;
  const shown: Evidence[] =
    items ?? (main ? [{ id: main.evidenceId, kind: 'photo', title, mimeType: 'image/jpeg', createdAt: '', picture: main, links: [] }] : []);

  const element = (
    <>
      {viewer && (
        <PictureViewer
          title={title}
          items={shown}
          startId={viewer.startId}
          loading={items === null && loadError === null}
          onOpenFile={onOpenFile}
          mainId={main?.evidenceId ?? null}
          canWrite={canWrite}
          changed={changed && { undo }}
          error={failure ?? loadError}
          onRetry={loadError ? () => void load() : null}
          onUseAsMain={(evidence) => void choose(evidence)}
          onAdjust={setAdjusting}
          onClose={() => {
            setViewer(null);
            setItems(null);
          }}
        />
      )}
      {adjusting?.picture && (
        <AdjustFrameDialog picture={adjusting.picture} alt={altText(adjusting)} onSaved={(evidence) => void saved(evidence)} onClose={() => setAdjusting(null)} />
      )}
      {/* Closed the viewer right after choosing: Undo is still at hand. */}
      <Snackbar
        open={!viewer && changed !== null}
        autoHideDuration={10_000}
        onClose={(_, reason) => reason !== 'clickaway' && setChanged(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 72, sm: 24 } }}
        message="Main picture changed"
        action={
          undo && (
            <Button color="primary" onClick={undo} sx={{ minHeight: 44 }}>
              Undo
            </Button>
          )
        }
      />
    </>
  );

  return { main, open, element };
}
