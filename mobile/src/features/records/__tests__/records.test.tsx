import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AddSheet } from '@/features/records/AddSheet';
import { RecordsPage } from '@/features/records/RecordsPage';
import { chooseFiles } from '@/lib/files';
import { asha, fakeApi, show } from '@/test/render';

jest.mock('@/lib/files', () => ({
  chooseFiles: jest.fn(),
  choosePhotos: jest.fn(),
  takePhoto: jest.fn(),
  forgetOpened: jest.fn(),
}));

const LIST = 'GET /patients/p1/records?q=&kind=';

test('documents still being read and those that failed are shown above the records', async () => {
  fakeApi({
    'GET /me': asha,
    [LIST]: {
      kinds: ['Lab report'],
      records: [{ id: 'r1', title: 'Blood count', kind: 'Lab report', date: '2026-12-01', provider: 'City Lab' }],
      uploads: [
        { id: 'u1', patient_id: 'p1', filename: 'x-ray.pdf', state: 'failed', error: 'No readable text was found.' },
      ],
    },
  });
  await show(<RecordsPage pid="p1" />);
  expect(await screen.findByText('Blood count')).toBeTruthy();
  expect(screen.getByText('Lab report · City Lab')).toBeTruthy();
  expect(screen.getByText('No readable text was found.')).toBeTruthy();
});

test('a file that cannot be added is named, with the reason, and the others still go', async () => {
  const files = ['one.pdf', 'two.pdf'].map((name) => ({ name, body: new Blob(['x']) }));
  jest.mocked(chooseFiles).mockResolvedValue(files);
  const calls = fakeApi({ 'GET /me': asha });
  const answer = global.fetch as jest.Mock;
  const table = answer.getMockImplementation()!;
  let sent = 0;
  answer.mockImplementation((url: string, init: RequestInit = {}) => {
    if (init.method !== 'POST') return table(url, init);
    void table(url, init);
    sent += 1;
    return sent === 1
      ? { ok: false, status: 409, json: async () => ({ detail: 'This file is already in the records.' }) }
      : { ok: true, status: 202, json: async () => ({ id: 'u2' }) };
  });
  const close = jest.fn();
  await show(<AddSheet pid="p1" onClose={close} />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Choose a file' }));
  expect(await screen.findByText('one.pdf: This file is already in the records.')).toBeTruthy();
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
  expect(close).not.toHaveBeenCalled();
});
