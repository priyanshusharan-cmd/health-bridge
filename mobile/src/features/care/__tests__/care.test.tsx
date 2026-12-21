import { fireEvent, screen } from '@testing-library/react-native';
import { CarePlan } from '@/features/care/CarePlan';
import { asha, fakeApi, show } from '@/test/render';

const doctor = { id: 'd1', name: 'Dr. Meera Shah', role: 'clinician', initials: 'MS' };

test('instructions open in the patient’s language and can be read in English', async () => {
  fakeApi({
    'GET /me': asha,
    'GET /languages': [{ code: 'hi', name: 'Hindi (हिन्दी)' }],
    'GET /patients/p1/tasks': [],
    'GET /patients/p1/instructions': [
      {
        id: 'i1',
        status: 'published',
        language: 'hi',
        translated: 'गोली खाने के बाद लें।',
        plain: 'Take the tablet after food.',
        author: doctor,
        created_at: '2026-12-20T09:00:00Z',
        acknowledgement: null,
      },
    ],
  });
  await show(<CarePlan pid="p1" />);
  expect(await screen.findByText('गोली खाने के बाद लें।')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
  expect(screen.getByText('Take the tablet after food.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'I understand' })).toBeTruthy();
});
