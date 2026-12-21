import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsultRoom } from './Consult';

const visit = {
  id: 'v1',
  patient_id: 'p1',
  clinician_id: 'd1',
  token: 4,
  status: 'in_consult',
  kind: 'walk_in',
  urgent: false,
  complaint: 'Tired',
  day: '2026-12-22',
  arrived_at: '2026-12-22T04:00:00Z',
  ready_at: null,
  started_at: '2026-12-22T04:20:00Z',
  completed_at: null,
  clinician: { id: 'd1', name: 'Dr. Shah', role: 'clinician' },
  triage: null,
  left: null,
  note_rev: 3,
  signed_by: null,
  signed_at: null,
  addenda: [],
  orders: [],
  vitals: [],
  note: {
    complaint: '',
    history: '',
    examination: '',
    assessment: '',
    plan: '',
    advice: '',
    diagnoses: [],
    prescription: [],
    follow_up_on: null,
  },
  allergy_matches: [],
  allergy_override: null,
  patient: {
    id: 'p1',
    name: 'Leela Thomas',
    initials: 'LT',
    phone: '',
    sex: 'female',
    date_of_birth: null,
    age: 47,
    mrn: 'HB000018',
    has_login: false,
    email: '',
    address: '',
    emergency_contact: '',
  },
  clinic: { name: 'Greenleaf', city: '', address: '', phone: '', registration_no: '' },
};

afterEach(() => vi.restoreAllMocks());

function open(onSave: (body: { rev: number; history: string }) => Promise<Response>) {
  const calls: { method: string; url: string }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url });
    if (method === 'PUT') return onSave(JSON.parse(String(init!.body)));
    if (url.endsWith('/encounters/v1')) return Response.json(visit);
    if (url.endsWith('/brief')) return Response.json({ brief: null, history: [], source_revision: 0 });
    return Response.json([]);
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/consult/v1']}>
        <Routes>
          <Route path="/consult/:eid" element={<ConsultRoom />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('consultation autosave', () => {
  it('waits for a slow save, then sends what was typed meanwhile with the new revision', async () => {
    const saves: { rev: number; history: string }[] = [];
    let finishFirst: () => void = () => {};
    open((body) => {
      saves.push(body);
      const reply = () => Response.json({ rev: body.rev + 1, allergy_matches: [] });
      return saves.length === 1
        ? new Promise((r) => {
            finishFirst = () => r(reply());
          })
        : Promise.resolve(reply());
    });
    const history = await screen.findByLabelText('History');
    await userEvent.type(history, 'Dizzy');
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2500 });
    await userEvent.type(history, ' on stairs');
    await new Promise((r) => setTimeout(r, 1100));
    expect(saves, 'never two saves at once').toHaveLength(1);
    finishFirst();
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 2500 });
    expect(saves[0]).toMatchObject({ rev: 3, history: 'Dizzy' });
    expect(saves[1]).toMatchObject({ rev: 4, history: 'Dizzy on stairs' });
    expect(await screen.findByText('All changes saved')).toBeInTheDocument();
  }, 10_000);

  it('does not sign while the note cannot be saved, and keeps the text', async () => {
    const calls = open(async () =>
      Response.json({ detail: 'The database is not responding.', code: 'x' }, { status: 503 }),
    );
    await userEvent.type(await screen.findByLabelText('Assessment'), 'Anaemia');
    await userEvent.click(screen.getByRole('button', { name: 'Sign and finish' }));
    expect(await screen.findByText(/has not been saved yet/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/sign'))).toBe(false);
    expect(screen.getByLabelText('Assessment')).toHaveValue('Anaemia');
  }, 10_000);
});
