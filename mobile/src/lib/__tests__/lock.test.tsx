import { act, fireEvent, screen } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { AppState, Text } from 'react-native';
import { AppLock } from '@/lib/lock';
import { asha, fakeApi, show } from '@/test/render';

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0 },
  getEnrolledLevelAsync: jest.fn(async () => 3),
  authenticateAsync: jest.fn(),
}));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn() }));
jest.mock('expo-screen-capture', () => ({
  enableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  preventScreenCaptureAsync: jest.fn(async () => {}),
  allowScreenCaptureAsync: jest.fn(async () => {}),
}));

const setting = jest.mocked(SecureStore.getItemAsync);
const prove = jest.mocked(LocalAuthentication.authenticateAsync);
const records = (
  <AppLock>
    <Text>Blood count</Text>
  </AppLock>
);

/** Plays the phone telling the app that it went to the background or came back. */
let tell: (state: 'background' | 'active') => void;
beforeEach(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    tell = listener as typeof tell;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  fakeApi({ 'GET /me': asha });
});
afterEach(() => jest.restoreAllMocks());

test('records stay hidden until the phone says it is its owner', async () => {
  setting.mockResolvedValue('on');
  prove.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
  await show(records);
  expect(await screen.findByText('Locked to keep your records private')).toBeTruthy();
  expect(screen.queryByText('Blood count')).toBeNull();
  prove.mockResolvedValueOnce({ success: true });
  await fireEvent.press(screen.getByRole('button', { name: 'Unlock' }));
  expect(await screen.findByText('Blood count')).toBeTruthy();
});

test('a setting that cannot be read counts as on', async () => {
  setting.mockRejectedValue(new Error('keychain'));
  prove.mockResolvedValue({ success: false, error: 'user_cancel' });
  await show(records);
  expect(await screen.findByText('Locked to keep your records private')).toBeTruthy();
});

test('it asks again after more than a minute away, and not before', async () => {
  setting.mockResolvedValue('on');
  prove.mockResolvedValueOnce({ success: true });
  await show(records);
  expect(await screen.findByText('Blood count')).toBeTruthy();
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now');
  const away = async (seconds: number) => {
    clock.mockReturnValue(now);
    await act(async () => tell('background'));
    clock.mockReturnValue(now + seconds * 1000);
    await act(async () => tell('active'));
  };
  await away(50);
  expect(screen.getByText('Blood count')).toBeTruthy();
  prove.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
  await away(70);
  expect(await screen.findByText('Locked to keep your records private')).toBeTruthy();
});

test('without the setting nobody is asked', async () => {
  setting.mockResolvedValue(null);
  prove.mockClear();
  await show(records);
  expect(await screen.findByText('Blood count')).toBeTruthy();
  expect(prove).not.toHaveBeenCalled();
});
