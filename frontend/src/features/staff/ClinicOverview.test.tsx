import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Report } from '../../lib/types';
import { ClinicOverview } from './ClinicOverview';

vi.mock('../../lib/auth', () => ({ useUser: () => ({ role: 'admin' }) }));

const report: Report = {
  days: 30,
  from: '2026-11-23',
  to: '2026-12-22',
  visits: { seen: 0, left: 0, no_show: 0, walk_in: 0, total: 0, by_day: [] },
  median_wait: null,
  median_consult: null,
  doctors: [],
  money: { by_method: [], by_day: [], collected: 0, due: 0, due_count: 0 },
  services: [],
  patients: 0,
  new_patients: 0,
};

function open(answers: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = Object.keys(answers).find((p) => String(url).includes(p));
      return Promise.resolve(new Response(JSON.stringify(path ? answers[path] : null), { status: 200 }));
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ClinicOverview />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const steps = (['details', 'prices', 'staff', 'hours'] as const).map((key) => ({ key, done: key === 'details' }));

it('shows a new clinic what is left to set up instead of empty charts', async () => {
  open({ '/reports': report, '/clinic/setup': { steps, opened: false } });
  expect(await screen.findByRole('heading', { name: 'Set up your clinic' })).toBeInTheDocument();
  expect(screen.getByText('3 left')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Invite staff' })).toHaveAttribute('href', '/staff');
  expect(screen.getByText('Set by each doctor')).toBeInTheDocument();
  expect(screen.queryByText(/collected/i)).not.toBeInTheDocument();
});

it('says so when a period has no visits', async () => {
  open({ '/reports': report, '/clinic/setup': { steps, opened: true } });
  expect(await screen.findByText('No visits in this period')).toBeInTheDocument();
});

it('leaves the waiting time out until it is known', async () => {
  open({ '/reports': { ...report, visits: { ...report.visits, total: 1 } } });
  expect(await screen.findByText(/0 visits/)).toBeInTheDocument();
  expect(screen.queryByText(/typical wait/)).not.toBeInTheDocument();
});
