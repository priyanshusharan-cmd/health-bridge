import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Brief } from '@web/lib/types';
import { BriefPage } from '@/features/doctor/BriefPage';
import { fakeApi, meera, show } from '@/test/render';

const brief = {
  id: 'b1',
  patient_id: 'p1',
  version: 2,
  status: 'pending',
  source_revision: 7,
  sections: [{ key: 'reason', label: 'Reason for visit', items: [] }],
  flags: [
    {
      id: 'f1',
      kind: 'conflict',
      severity: 'high',
      title: 'Penicillin allergy',
      detail: 'Two sources disagree.',
      citations: [
        { source_id: 'r1', source_type: 'record', title: 'Discharge note', page: 2, quote: 'No known allergies' },
      ],
    },
  ],
  sources: [],
  coverage: { records_available: 1, records_included: 1, excluded: [], shortened: [] },
  created_by: { id: 'd1', name: 'Dr. Meera Shah' },
  created_at: new Date().toISOString(),
  reviews: [],
} as unknown as Brief;

const answers = (source_revision: number) => ({
  'GET /me': meera,
  'GET /patients/p1/brief': { brief, history: [], source_revision },
  'POST /briefs/b1/review': { conversation_id: null },
});

test('a conflict has to be confirmed before the brief can be approved', async () => {
  const calls = fakeApi(answers(7));
  await show(<BriefPage pid="p1" />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Approve brief' }));
  expect(calls.some((c) => c.method === 'POST')).toBe(false);

  await fireEvent.press(screen.getByLabelText('Confirmed with the patient'));
  await fireEvent.press(screen.getByRole('button', { name: 'Approve brief' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/briefs/b1/review',
      body: { outcome: 'approved', source_revision: 7, confirmed_flags: ['f1'] },
    }),
  );
});

test('a brief made before the record changed cannot be reviewed', async () => {
  fakeApi(answers(8));
  await show(<BriefPage pid="p1" />);
  expect(await screen.findByText('This brief is out of date')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Approve brief' })).toBeNull();
  expect(screen.queryByLabelText('Confirmed with the patient')).toBeNull();
});
