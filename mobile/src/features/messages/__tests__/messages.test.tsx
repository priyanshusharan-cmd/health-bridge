import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ThreadPage } from '@/features/messages/ThreadPage';
import { asha, fakeApi, show } from '@/test/render';

const doctor = { id: 'd1', name: 'Dr. Meera Shah', role: 'clinician', initials: 'MS', online: true, specialty: '' };

test('a conversation shows who said what, and a reply is sent once', async () => {
  const calls = fakeApi({
    'GET /me': asha,
    'GET /conversations/c1': {
      id: 'c1',
      patient_id: 'p1',
      subject: 'Iron tablets',
      status: 'open',
      resolution: null,
      participants: [doctor],
      messages: [
        { id: 'm1', author: { id: 'p1', name: 'Asha Rao' }, text: 'With milk?', created_at: '2026-12-20T09:00:00Z' },
        { id: 'm2', author: doctor, text: 'Better with water.', created_at: '2026-12-20T09:05:00Z' },
      ],
    },
    'POST /conversations/c1/messages': { id: 'm3' },
  });
  await show(<ThreadPage id="c1" />);
  expect(await screen.findByText('Better with water.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Reply'), 'Thank you');
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(screen.getByLabelText('Reply').props.value).toBe(''));
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ text: 'Thank you' }]);
});
