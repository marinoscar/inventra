import { OnboardingProvider } from '@marinoscar/platform-web/onboarding/headless';
import { fireEvent, screen, waitFor } from '@testing-library/react';

import { AskPage } from '../pages/ask/AskPage';
import { list, PERMISSIONS as ASK, show } from './askFixtures';

const PERMISSIONS = [...ASK, 'user_settings:read'];

const step = (id: string, title: string, status: 'done' | 'todo', detail: string | null = null) => ({
  id, audience: 'user', tier: 'recommended', status, title, description: `About ${title}`, actionLabel: 'Start', href: '/', detail, blockedReason: null, skippable: false, skipped: false,
});

const steps = [
  step('home.property', 'Add your home', 'done'),
  step('home.place', 'Add a place', 'done'),
  step('home.photo', 'Take a photo of a shelf', 'todo'),
  step('home.ask', 'Ask a question', 'todo', '"What is in Pantry?"'),
];

const responses = (dismissed: string | null = null) => ({
  'GET /properties': list([{ id: 'h', name: 'Hillside house', archivedAt: null }]),
  'GET /properties/h/places': [{ id: 'p', name: 'Pantry' }],
  'GET /inventory': list([]),
  'GET /captures/to-review': { ...list(), readyCount: 0 },
  'GET /conversations': list(),
  'GET /onboarding': {
    settings: { welcomeSeenAt: 'x', checklistDismissedAt: dismissed, adminDismissedAt: null, skipped: [] },
    user: { steps, completed: 2, total: 4, requiredDone: true, allResolved: false },
    admin: null,
  },
  'GET /user-settings': { version: 1 },
  'PATCH /user-settings': {},
});

const page = (
  <OnboardingProvider>
    <AskPage />
  </OnboardingProvider>
);

describe('the first steps on Ask', () => {
  it('shows what is done by name, and starts the next one', async () => {
    const host = show(page, { responses: responses(), permissions: PERMISSIONS });

    expect(await screen.findByRole('heading', { name: 'Four steps to your first answer' })).toBeInTheDocument();
    expect(await screen.findByText('Hillside house', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('Pantry', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/capture');
    expect(screen.getByRole('link', { name: 'Add one item by hand instead.' })).toHaveAttribute('href', '/inventory/new');

    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(host.requests.map((r) => `${r.method} ${r.path}`)).toContain('PATCH /user-settings'));
  });

  it('is not shown after "Later"', async () => {
    const host = show(page, { responses: responses('2027-01-01T00:00:00.000Z'), permissions: PERMISSIONS });
    await waitFor(() => expect(host.requests.map((r) => r.path)).toContain('/onboarding'));
    expect(screen.queryByRole('button', { name: 'Later' })).not.toBeInTheDocument();
  });
});
