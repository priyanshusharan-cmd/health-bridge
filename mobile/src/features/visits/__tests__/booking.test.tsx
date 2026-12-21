import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BookSheet } from '@/features/visits/BookSheet';
import { asha, fakeApi, show } from '@/test/render';

const at = (daysAhead: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const first = at(1, 10);
const later = at(2, 15);
const answers = {
  'GET /me': asha,
  'GET /doctors': [{ id: 'd1', name: 'Dr. Meera Shah', initials: 'MS', specialty: 'General medicine' }],
  'GET /clinicians/d1/slots?days=21': {
    timezone: 'Asia/Kolkata',
    slot_minutes: 20,
    location: 'Room 204',
    modes: ['in_person'],
    slots: [first, later],
  },
};

test('a time is chosen, then booked with that doctor', async () => {
  const calls = fakeApi({ ...answers, 'POST /patients/p1/appointments': { id: 'a1' } });
  const close = jest.fn();
  await show(<BookSheet pid="p1" onClose={close} />);
  const time = await screen.findByRole('radio', { name: '10:00' });
  expect(screen.getByRole('button', { name: 'Book visit' })).toBeDisabled();
  await fireEvent.press(time);
  await fireEvent.press(screen.getByRole('button', { name: 'Book visit' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
    clinician_id: 'd1',
    starts_at: first,
    mode: 'in_person',
    reason: '',
  });
});

test('a time someone else just took is explained, and the sheet stays open', async () => {
  fakeApi({
    ...answers,
    'POST /patients/p1/appointments': {
      status: 409,
      body: { detail: 'That time was just taken. Choose another.', code: 'slot_taken' },
    },
  });
  const close = jest.fn();
  await show(<BookSheet pid="p1" onClose={close} />);
  await fireEvent.press(await screen.findByRole('radio', { name: '10:00' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Book visit' }));
  expect(await screen.findByText('That time was just taken. Choose another.')).toBeTruthy();
  expect(close).not.toHaveBeenCalled();
});
