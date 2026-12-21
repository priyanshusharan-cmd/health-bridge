import { screen } from '@testing-library/react-native';
import type { PatientCard, QueueCard, TodayQueue } from '@web/lib/types';
import Start from '@/app/(tabs)/index';
import { fakeApi, meera, show } from '@/test/render';

const NOTHING_NEW = { items: [], unread: 0 };

const kabir = {
  patient: { id: 'p2', name: 'Kabir Mehta', initials: 'KM', age: 42, sex: 'male' },
  progress: {
    steps: [
      { key: 'intake', state: 'done' },
      { key: 'review', state: 'flag' },
    ],
    conflicts: 1,
    intake_reason: 'Chest pain',
  },
  next_visit: null,
  reasons: [{ kind: 'review', text: 'Brief ready to review · 1 conflict' }],
  score: 1,
} as unknown as PatientCard;

const today: TodayQueue = {
  timezone: 'Asia/Kolkata',
  needs_you: [kabir],
  all_clear: [],
  visits_today: [],
  counts: { patients: 1, to_review: 1, messages: 0, visits_today: 0 },
};

const inClinic = (id: string, doctor: string, name: string, status: string) =>
  ({
    id,
    token: 4,
    status,
    urgent: false,
    complaint: 'Fever',
    arrived_at: new Date(Date.now() - 20 * 60_000).toISOString(),
    clinician: { id: doctor, name: 'Dr. Meera Shah' },
    patient: { id: `of-${id}`, name, age: 30, sex: 'male' },
  }) as unknown as QueueCard;

test('a doctor sees who needs them and who is in the clinic for them', async () => {
  fakeApi({
    'GET /me': meera,
    'GET /today': today,
    'GET /notifications': NOTHING_NEW,
    'GET /queue': {
      encounters: [
        inClinic('e1', 'd1', 'Rohan Pillai', 'ready'),
        inClinic('e2', 'd2', 'Suresh Patil', 'ready'),
        inClinic('e3', 'd1', 'Fatima Ansari', 'completed'),
      ],
      expected: [],
    },
  });
  await show(<Start />);
  expect(await screen.findByText(/Rohan Pillai/)).toBeTruthy();
  expect(screen.queryByText(/Suresh Patil/)).toBeNull();
  expect(screen.queryByText(/Fatima Ansari/)).toBeNull();
  expect(await screen.findByText(/Kabir Mehta/)).toBeTruthy();
  expect(screen.getByText('Brief ready to review · 1 conflict')).toBeTruthy();
  expect(screen.getByLabelText('Visit details: done; Review: needs attention, conflict or flag')).toBeTruthy();
});

test('someone without a phone screen for their work is told where it is, and nothing is asked for them', async () => {
  const calls = fakeApi({
    'GET /me': { ...meera, role: 'lab', permissions: ['lab'] },
    'GET /notifications': NOTHING_NEW,
  });
  await show(<Start />);
  expect(await screen.findByText('Your work is on the website')).toBeTruthy();
  expect(calls.some((c) => c.path === '/queue' || c.path === '/today')).toBe(false);
});
