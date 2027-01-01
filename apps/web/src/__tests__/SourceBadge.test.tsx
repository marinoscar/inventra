import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { SourceBadge } from '../pages/inventory/SourceBadge';
import type { FactSource } from '../pages/inventory/itemApi';

const recordedAt = '2026-12-12T12:00:00.000Z';
const person = { id: 'u1', name: 'Person A' };

const show = (source: FactSource, proofs: Parameters<typeof SourceBadge>[0]['proofs'] = []) =>
  render(
    <MemoryRouter>
      <SourceBadge fact={{ source, recordedBy: person, recordedAt }} proofs={proofs} />
    </MemoryRouter>,
  );

describe('SourceBadge', () => {
  it.each([
    ['inferred', 'Suggested'],
    ['stated', 'You said so'],
    ['read', 'Read from a document'],
    ['observed', 'Checked'],
  ] as const)('says %s in words, with an icon that is not read out', (source, words) => {
    show(source);

    const badge = screen.getByRole('button', { name: words });
    expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('opens to the source, the person, the date and the file at its page', () => {
    show('read', [{ evidenceId: 'receipt', linkId: 'l9', title: 'Invented receipt', page: 2 }]);
    fireEvent.click(screen.getByRole('button', { name: 'Read from a document' }));

    const dialog = screen.getByRole('dialog', { name: 'Source: Read from a document' });
    expect(within(dialog).getByText('Read from a document and confirmed.')).toBeInTheDocument();
    expect(within(dialog).getByText('By Person A, Dec 12, 2026')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open Invented receipt, page 2' })).toHaveAttribute('href', '/evidence/receipt?link=l9');
  });

  it('says when no file backs it up', () => {
    show('stated');
    fireEvent.click(screen.getByRole('button', { name: 'You said so' }));

    expect(screen.getByText('No file is linked to this detail.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
