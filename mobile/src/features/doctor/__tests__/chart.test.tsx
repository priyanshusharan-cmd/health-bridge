import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { Overview } from '@web/lib/types';
import Patients from '@/app/(tabs)/patients';
import { ChartPage } from '@/features/doctor/ChartPage';
import { PatientChart } from '@/features/doctor/PatientChart';
import { Text } from '@/ui';
import { fakeApi, meera, show } from '@/test/render';

const card = (id: string, name: string) => ({
  patient: { id, name, initials: name[0], age: 42, sex: 'male' },
  progress: { steps: [{ key: 'intake', state: 'done' }], conflicts: 0, intake_reason: 'Chest pain' },
  next_visit: null,
  reasons: [{ kind: 'message', text: 'Asked: can I exercise?', conversation_id: 'c9' }],
  score: 1,
});

const overview = {
  patient: { ...card('p2', 'Kabir Mehta').patient, phone: '', email: 'kabir@home.example' },
  card: card('p2', 'Kabir Mehta'),
  care_team: [],
  open_tasks: [],
  open_task_count: 0,
  latest_vitals: [],
  counts: { records: 3, medications: 1, allergies: 0, unread_messages: 1 },
} as unknown as Overview;

const NOTHING_NEW = { items: [], unread: 0 };

test('what waits for the doctor is on top and one tap away', async () => {
  const push = jest.spyOn(router, 'push').mockImplementation(() => {});
  fakeApi({
    'GET /me': meera,
    'GET /patients/p2/overview': overview,
    'GET /patients/p2/intake': { current: null, history: [] },
  });
  await show(<PatientChart pid="p2" />);
  await fireEvent.press(await screen.findByText('Reply'));
  expect(push).toHaveBeenCalledWith('/messages/c9');
  expect(screen.getByText('1 medicine, 0 allergies')).toBeTruthy();
});

test('every page of a chart says whose it is', async () => {
  fakeApi({ 'GET /me': meera, 'GET /patients/p2/overview': overview });
  await show(
    <ChartPage pid="p2" title="Records">
      <Text>Blood count</Text>
    </ChartPage>,
  );
  expect(await screen.findByText('Kabir Mehta')).toBeTruthy();
});

test('the list can be searched by name', async () => {
  fakeApi({
    'GET /me': meera,
    'GET /notifications': NOTHING_NEW,
    'GET /patients': [card('p2', 'Kabir Mehta'), card('p3', 'Lakshmi Iyer')],
  });
  await show(<Patients />);
  expect(await screen.findByText(/Lakshmi Iyer/)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Find by name'), 'kab');
  expect(screen.queryByText(/Lakshmi Iyer/)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Find by name'), 'zz');
  expect(screen.getByText('Nobody on your list has that name.')).toBeTruthy();
});
