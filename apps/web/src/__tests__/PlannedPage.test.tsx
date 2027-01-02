import { REPO_URL } from '@app/shared';
import { render, screen } from '@testing-library/react';

import { PlannedPage } from '../pages/PlannedPage';

describe('PlannedPage', () => {
  it('says it is not built and links its epic', () => {
    render(<PlannedPage title="Care" summary="Not yet." includes={['Reminders']} epic={9} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Care' })).toBeInTheDocument();
    expect(screen.getByText('Not built yet')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', `${REPO_URL}/issues/9`);
  });
});
