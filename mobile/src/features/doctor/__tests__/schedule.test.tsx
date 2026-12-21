import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { isoDate, mondayOf } from '@web/features/clinician/week';
import { time } from '@web/lib/format';
import type { Appointment } from '@web/lib/types';
import Schedule from '@/app/(tabs)/schedule';
import { fakeApi, meera, show } from '@/test/render';

const at = (hour: number, minute = 0) => {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
};

const visit = (id: string, start: Date, name: string) =>
  ({
    id,
    patient_id: `of-${id}`,
    starts_at: start.toISOString(),
    ends_at: new Date(start.getTime() + 20 * 60_000).toISOString(),
    mode: 'in_person',
    location: 'Room 2',
    reason: '',
    status: 'booked',
    patient: { id: `of-${id}`, name, initials: name[0] },
  }) as unknown as Appointment;

const week = `GET /schedule?start=${isoDate(mondayOf(new Date()))}&days=7`;
const hours = { slot_minutes: 20, windows: [{ weekday: 0, start: '09:00', end: '12:00' }] };

test('the day shows visits and the open time around them', async () => {
  fakeApi({
    'GET /me': meera,
    'GET /notifications': { items: [], unread: 0 },
    [week]: {
      appointments: [visit('a1', at(9, 20), 'Asha Rao')],
      slots: [at(9), at(9, 20), at(9, 40), at(10)].map((d) => d.toISOString()),
      availability: hours,
    },
  });
  await show(<Schedule />);
  expect(await screen.findByText('Asha Rao')).toBeTruthy();
  expect(screen.getAllByText('Open')).toHaveLength(2);
  expect(screen.getByText(`${time(at(9, 40))}–${time(at(10, 20))}`)).toBeTruthy();
});

test('after its start a visit can be marked as seen, not cancelled', async () => {
  const calls = fakeApi({
    'GET /me': meera,
    'GET /notifications': { items: [], unread: 0 },
    [week]: { appointments: [visit('a1', at(0), 'Asha Rao')], slots: [], availability: hours },
    'POST /appointments/a1/outcome': {},
  });
  await show(<Schedule />);
  await fireEvent.press(await screen.findByText('Asha Rao'));
  expect(screen.queryByRole('button', { name: 'Cancel visit' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Mark as seen' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/appointments/a1/outcome',
      body: { status: 'completed' },
    }),
  );
});
