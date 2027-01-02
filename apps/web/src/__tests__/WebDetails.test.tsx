import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WebDetails, type WebFound } from '../pages/capture/WebDetails';

const value = { field: 'extra:Battery', label: 'Battery', value: '2 Ah', url: 'https://example.com/d', site: 'example.com', change: 'add' as const, current: null, ticked: true };
const web: WebFound = { lookupId: 'l', status: 'done', reason: null, choices: [], choice: null, values: [value] };
const show = (found: WebFound, onTick = vi.fn()) => render(<WebDetails web={found} onChoose={vi.fn()} onTick={onTick} />);

describe('WebDetails', () => {
  it('names the site of each value and lets it be unticked', () => {
    const onTick = vi.fn();
    show(web, onTick);
    expect(screen.getByRole('link', { name: /example\.com/ })).toHaveAttribute('href', value.url);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use Battery from the web' }));
    expect(onTick).toHaveBeenCalledWith('extra:Battery', false);
  });

  it('asks about a difference, and says why there is nothing', () => {
    const { rerender } = show({ ...web, values: [{ ...value, change: 'differs', current: '3 Ah', ticked: false }] });
    expect(screen.getByText('Which is right?')).toBeInTheDocument();
    rerender(<WebDetails web={{ ...web, status: 'failed', reason: 'WEB_SEARCH_OFF', values: [] }} onChoose={vi.fn()} onTick={vi.fn()} />);
    expect(screen.getByText(/Web search is off/)).toBeInTheDocument();
  });
});
