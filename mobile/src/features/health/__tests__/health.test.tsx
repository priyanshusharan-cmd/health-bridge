import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { MedicineSheet } from '@/features/health/MedicineSheet';
import { ReadingSheet } from '@/features/health/ReadingSheet';
import { asha, fakeApi, show } from '@/test/render';

test('tablets are counted per time of day and sent the way a chemist writes them', async () => {
  const calls = fakeApi({ 'GET /me': asha, 'POST /patients/p1/medications': { id: 'm1' } });
  const close = jest.fn();
  await show(<MedicineSheet pid="p1" onClose={close} />);
  await fireEvent.changeText(await screen.findByLabelText('Medicine'), 'Metformin');
  await fireEvent.press(screen.getByRole('button', { name: 'One more, Night' }));
  expect(screen.getByRole('button', { name: 'One less, Noon' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ name: 'Metformin', schedule: [1, 0, 1] });
});

test('blood pressure asks for two numbers and says which one the server refused', async () => {
  const calls = fakeApi({
    'GET /me': asha,
    'POST /patients/p1/vitals': {
      status: 422,
      body: { detail: 'Check the reading.', code: 'invalid', fields: { systolic: 'Between 50 and 300.' } },
    },
  });
  const close = jest.fn();
  await show(<ReadingSheet pid="p1" first="blood_pressure" onClose={close} />);
  await fireEvent.changeText(await screen.findByLabelText('Top number'), '12o0');
  await fireEvent.changeText(screen.getByLabelText('Bottom number'), '80');
  await fireEvent.press(screen.getByRole('button', { name: 'Save reading' }));
  expect(await screen.findByText('Between 50 and 300.')).toBeTruthy();
  expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ value: null, systolic: 120, diastolic: 80 });
  expect(close).not.toHaveBeenCalled();
});
