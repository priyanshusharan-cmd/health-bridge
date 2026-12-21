import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider, ME } from '../../lib/auth';
import type { User } from '../../lib/types';
import { CareTeam } from './CareTeam';

afterEach(() => vi.restoreAllMocks());

it('asks first, then removes the doctor', async () => {
  let team = [{ id: 'd1', name: 'Dr. Leela Varma', initials: 'LV', specialty: 'Family medicine' }];
  const sent: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent.push(`${init?.method ?? 'GET'} ${String(input)}`);
    if (init?.method === 'DELETE') team = [];
    return Response.json(init?.method === 'DELETE' ? { ok: true } : { care_team: team });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(ME, { id: 'p1', role: 'patient', is_demo: false } as User);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuthProvider>
          <CareTeam />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await userEvent.click(await screen.findByRole('button', { name: 'Remove Dr. Leela Varma' }));
  expect(sent.some((s) => s.startsWith('DELETE'))).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'Remove doctor' }));
  await waitFor(() => expect(sent).toContain('DELETE /api/v1/patients/p1/care-team/d1'));
  expect(await screen.findByText(/No doctor can open your record/)).toBeInTheDocument();
});
