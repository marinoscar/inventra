import { REPO_URL } from '@app/shared';
import { render, screen } from '@testing-library/react';

import { PLANNED_PAGES } from '../config/plannedPages';
import { PlannedPage } from '../pages/PlannedPage';

describe('PlannedPage', () => {
  it.each(Object.values(PLANNED_PAGES).map((page) => [page.title, page] as const))('%s says it is not built and links its epic', (title, page) => {
    render(<PlannedPage {...page} />);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText('Not built yet')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', `${REPO_URL}/issues/${page.epic}`);
  });
});
