// Invented batches and a large capture, for the review screens.
import type { Capture, Proposal, ReviewBatch, ReviewPageData } from '../pages/capture/api';
import { capture, proposal } from './captureFixtures';
import { picture } from './pictureFixtures';

export const batch = (id: string, over: Partial<ReviewBatch> = {}): ReviewBatch => ({
  id,
  section: 'ready',
  purpose: 'items',
  subject: 'several',
  createdAt: '2027-01-01T12:00:00.000Z',
  place: { id: 'garage', propertyId: 'h', propertyName: 'Hillside house', path: ['Garage'] },
  photoCount: 12,
  cover: picture('e1'),
  title: 'Cordless drill',
  counts: { total: 9, open: 9, ready: 9, questions: 0, accepted: 0, alreadyHere: 0 },
  progress: { donePhotos: 12, totalPhotos: 12, found: 9 },
  failed: null,
  waiting: false,
  ...over,
});

export const toReview = (items: ReviewBatch[] = [], over: Partial<ReviewPageData> = {}): ReviewPageData => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
  readyCount: items.filter((each) => each.section === 'ready').length,
  ...over,
});

const NAMES = ['Drill bit set', 'LED bulb', 'Work gloves', 'Claw hammer', 'Stud finder', 'Tape measure', 'Wood glue'];

export const questionOf = (id: string, position: number, name: string): Proposal =>
  proposal(id, position, name, {
    status: 'needs_answer',
    question: { kind: 'choice', text: `Which ${name}?`, detail: null, options: [{ id: 'a', label: 'This one' }] },
  });

/** Seven ready things and two questions from twelve photos in three groups. */
export function large(over: Partial<Capture> = {}): Capture {
  const photos = Array.from({ length: 12 }, (_, i) => ({ id: `ph${i + 1}`, evidenceId: `e${i + 1}`, position: i + 1, picture: picture(`e${i + 1}`) }));
  const ready = NAMES.map((name, i) => proposal(`r${i + 1}`, i + 1, name, { photoId: `ph${i + 1}`, photos: [{ photoId: `ph${i + 1}`, box: null }] }));
  const questions = [questionOf('q1', 8, 'paint'), questionOf('q2', 9, 'screws')].map((each, i) => ({ ...each, photoId: `ph${8 + i}`, photos: [{ photoId: `ph${8 + i}`, box: null }] }));
  const done = (from: number, to: number) => photos.slice(from, to).map((each) => each.id);
  return capture({
    // No place: the list as review-many draws it (one with a place is in AlreadyHere.test).
    placeId: null,
    place: null,
    photos,
    proposals: [...ready, ...questions],
    groups: [
      { id: 'g1', position: 1, status: 'done', failureCode: null, photoIds: done(0, 5) },
      { id: 'g2', position: 2, status: 'done', failureCode: null, photoIds: done(5, 10) },
      { id: 'g3', position: 3, status: 'done', failureCode: null, photoIds: done(10, 12) },
    ],
    progress: { donePhotos: 12, totalPhotos: 12, found: 9 },
    ...over,
  });
}
