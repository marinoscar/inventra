import type { Capture, Proposal } from '../pages/capture/api';
import { picture } from './pictureFixtures';

// An invented shelf.

export const proposal = (id: string, position: number, name: string, over: Partial<Proposal> = {}): Proposal => ({
  id,
  sessionId: 'c1',
  photoId: 'ph1',
  box: { x: 0.1 * position, y: 0.2, w: 0.08, h: 0.2 },
  photos: [{ photoId: 'ph1', box: { x: 0.1 * position, y: 0.2, w: 0.08, h: 0.2 } }],
  sources: [],
  photoReading: null,
  position,
  status: 'ready',
  name,
  description: null,
  looks: null,
  usedFor: null,
  alsoCalled: [],
  labelText: null,
  brand: null,
  model: null,
  categoryId: 'supplies',
  attributes: {},
  extraDetails: [],
  quantity: 1,
  countIsCertain: true,
  trackAs: 'stock',
  placeId: null,
  place: null,
  expiresOn: null,
  match: null,
  productId: null,
  product: null,
  alreadyHere: null,
  heldElsewhere: 0,
  question: null,
  labelReading: null,
  editedFields: [],
  accepted: null,
  decidedBy: null,
  ...over,
});

export const pantry = { id: 'pantry', propertyId: 'h', propertyName: 'Hillside house', path: ['Pantry'] };

export const flour = proposal('p1', 1, 'Almond flour', { labelText: 'Almond flour 1 lb', expiresOn: '2027-01-09' });
export const batteries = proposal('p3', 3, 'AA batteries', { quantity: 2, countIsCertain: false });
export const bulb = proposal('p5', 5, 'Light bulb', {
  quantity: 2,
  status: 'needs_answer',
  question: { kind: 'choice', text: 'Which bulbs are these?', detail: 'The label faces away.', options: [{ id: 'e26', label: 'Same as my E26 bulbs' }] },
});

export const capture = (over: Partial<Capture> = {}): Capture => ({
  id: 'c1',
  purpose: 'items',
  subject: 'several',
  suggestedPurpose: null,
  placeSuggestion: null,
  status: 'ready',
  failureCode: null,
  placeId: 'pantry',
  place: pantry,
  createdAt: '2027-01-01T10:00:00.000Z',
  photos: [{ id: 'ph1', evidenceId: 'e1', position: 1, picture: picture('e1') }],
  proposals: [flour, batteries, bulb],
  accepts: [],
  groups: [{ id: 'g1', position: 1, status: 'done', failureCode: null, photoIds: ['ph1'] }],
  progress: { donePhotos: 1, totalPhotos: 1, found: 3 },
  notShown: 0,
  ...over,
});
