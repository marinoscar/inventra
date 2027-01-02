// How one batch reads on "To review". Display only: which section it is in and
// what it holds come from the API.
import type { ReviewBatch } from '../capture/api';
import { count, dayLabel, failureText } from '../capture/display';

const where = (batch: ReviewBatch) => batch.place?.path.at(-1);

export function titleOf(batch: ReviewBatch): string {
  if (batch.section === 'needs_hand') {
    return batch.failed ? `${count(batch.failed.photos, 'photo', 'photos')} could not be read` : 'Nothing was found';
  }
  if (batch.section === 'working') return `${count(batch.photoCount, 'photo', 'photos')}, ${where(batch) ?? 'no place yet'}`;
  if (batch.purpose === 'place') return 'A place to name';
  const left = batch.counts.accepted > 0 ? ' left' : '';
  const things = `${count(batch.counts.open, 'thing', 'things')}${left}`;
  const place = where(batch);
  return place ? `${place}, ${things}` : `${things}, no place yet`;
}

export function lineOf(batch: ReviewBatch): string {
  const photos = count(batch.photoCount, 'photo', 'photos');
  if (batch.section === 'needs_hand') {
    const read = batch.photoCount - (batch.failed?.photos ?? 0);
    const rest = batch.counts.open > 0 && read > 0 ? ` The other ${read} ${read === 1 ? 'is' : 'are'} ready` : '';
    return `${batch.failed ? failureText(batch.failed.code) : 'Try again with more light.'}${rest}`;
  }
  if (batch.section === 'working') {
    if (batch.waiting) return 'Waiting its turn';
    const { donePhotos, totalPhotos, found } = batch.progress;
    return `${donePhotos} of ${totalPhotos} done. ${count(found, 'thing', 'things')} so far`;
  }
  const { accepted, total, questions } = batch.counts;
  if (accepted > 0) return `${photos}. You added ${accepted} of ${total}`;
  const asked = questions > 0 ? `. ${count(questions, 'question', 'questions')}` : '';
  return `${photos}, ${dayLabel(batch.createdAt)}${asked}`;
}
