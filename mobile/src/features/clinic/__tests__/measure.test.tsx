import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { QueueCard } from '@web/lib/types';
import { ClinicToday } from '@/features/clinic/ClinicToday';
import { fakeApi, meera, show } from '@/test/render';

const waiting = {
  id: 'e1',
  token: 4,
  status: 'waiting',
  urgent: false,
  complaint: 'Fever',
  arrived_at: new Date().toISOString(),
  triage: null,
  clinician: { id: 'd1', name: 'Dr. Meera Shah' },
  patient: { id: 'p1', name: 'Rohan Pillai', age: 30, sex: 'male' },
} as unknown as QueueCard;

const answers = {
  'GET /notifications': { items: [], unread: 0 },
  'GET /queue': { encounters: [waiting], expected: [] },
  'POST /encounters/e1/triage': {},
};

test('a nurse measures someone who waits and passes them on', async () => {
  const calls = fakeApi({ ...answers, 'GET /me': { ...meera, role: 'nurse', permissions: ['queue', 'triage'] } });
  await show(<ClinicToday />);
  await fireEvent.press(await screen.findByText(/Rohan Pillai/));
  await fireEvent.changeText(screen.getByLabelText('Temperature (°C)'), '38,2');
  await fireEvent.press(screen.getByLabelText('Urgent: move to the front of the queue'));
  await fireEvent.press(screen.getByRole('button', { name: 'Save and mark ready' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/encounters/e1/triage',
      body: { readings: [{ type: 'temperature', value: 38.2 }], urgent: true },
    }),
  );
});

test('the front desk sees the queue but cannot open the measurements', async () => {
  fakeApi({ ...answers, 'GET /me': { ...meera, role: 'reception', permissions: ['queue', 'desk'] } });
  await show(<ClinicToday />);
  await fireEvent.press(await screen.findByText(/Rohan Pillai/));
  expect(screen.queryByText('Token 4')).toBeNull();
});
