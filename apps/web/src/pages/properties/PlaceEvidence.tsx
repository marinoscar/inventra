import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useNavigate } from 'react-router-dom';

import { isDocument, type Evidence, type PictureData } from '../../pictures/api';
import { useItemPictures } from '../../pictures/useItemPictures';
import { useEvidenceCard } from '../inventory/EvidenceCard';
import type { Place } from './api';

/** The photos and documents of one place. */
export function PlaceEvidence({
  place,
  archived,
  onChanged,
}: {
  place: Place & { picture?: PictureData | null };
  archived: boolean;
  /** Reloads the place: a new file or choice may have changed its main picture. */
  onChanged: () => void | Promise<unknown>;
}) {
  const { viewer } = usePlatformHost();
  const navigate = useNavigate();
  const canWrite = viewer.hasPermission('inventory:write') && !archived;
  const openFile = (file: Evidence) => void navigate(`/evidence/${file.id}`);
  const pictures = useItemPictures({
    subject: { type: 'place', id: place.id },
    picture: place.picture,
    title: place.name,
    canWrite,
    onChanged: async () => void (await onChanged()),
    onOpenFile: openFile,
  });
  const evidence = useEvidenceCard({
    subject: { key: 'placeId', id: place.id },
    canWrite,
    onChanged,
    onOpen: (file) => (isDocument(file) ? openFile(file) : pictures.open(file.id)),
  });
  return (
    <>
      {evidence.card}
      {evidence.element}
      {pictures.element}
    </>
  );
}
