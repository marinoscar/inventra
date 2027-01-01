import type { Evidence, PictureData } from '../pictures/api';

// Invented pictures; the links are never fetched (jsdom loads no images).

export const picture = (id: string, over: Partial<PictureData> = {}): PictureData => ({
  evidenceId: id,
  width: 1600,
  height: 1200,
  color: '#6a6962',
  backdrop: 'photo',
  focus: null,
  urls: { '320': `https://files.example/${id}-320`, '960': `https://files.example/${id}-960`, '1920': `https://files.example/${id}-1920` },
  ...over,
});

export const evidence = (id: string, over: Partial<Evidence> = {}, subject: { productId?: string; isMain?: boolean } = {}): Evidence => ({
  id,
  kind: 'photo',
  title: `Invented ${id}`,
  mimeType: 'image/jpeg',
  createdAt: '2026-12-14T12:00:00.000Z',
  picture: picture(id),
  links: [{ id: `${id}-link`, productId: subject.productId ?? 'drill', assetId: null, placeId: null, isMain: subject.isMain ?? false }],
  ...over,
});
