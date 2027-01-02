import { screen } from '@testing-library/react';

import type { AskMessage } from '../pages/ask/api';
import { Message } from '../pages/ask/Message';
import { show } from './askFixtures';

const answer = (patch: Partial<AskMessage>): AskMessage => ({ id: 'm', role: 'assistant', content: '', status: 'done', ...patch });

describe('Message', () => {
  it('keeps links, pictures and scripts in the model text as text, with bold and lists only', () => {
    const content = '<script>alert(1)</script> [here](https://example.test) ![x](https://example.test/x.png)\n\n- **one**\n- two';
    show(<Message message={answer({ content })} onChanged={() => undefined} />);

    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toHaveTextContent('[here](https://example.test)');
    expect(document.querySelector('script, img')).toBeNull();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('one').tagName).toBe('STRONG');
  });

  it('says what was moved, with Undo', () => {
    const move = { name: 'Drill', quantity: 1, from: ['Hill house', 'Garage'], to: ['Hill house', 'Attic'], movementId: 'v1', undoable: true };
    show(<Message message={answer({ moves: [move] })} onChanged={() => undefined} />);

    expect(screen.getByText('Moved Drill')).toBeInTheDocument();
    expect(screen.getByText('Garage to Attic')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('links to its sources', () => {
    show(<Message message={answer({ content: 'Yes.', sources: [{ type: 'capture', id: 'c1' }] })} onChanged={() => undefined} />);
    expect(screen.getByRole('link', { name: 'Review what the photos show' })).toHaveAttribute('href', '/capture/c1');
  });
});
