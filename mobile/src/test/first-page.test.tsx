import { screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { queryClient } from '@/lib/queryClient';
import { asha, fakeApi } from './render';

const open = (address: string) => renderRouter('./src/app', { initialUrl: address });

afterEach(() => queryClient.clear());

describe('someone who is not signed in', () => {
  beforeEach(() => void fakeApi({ 'GET /me': { status: 401, body: { detail: 'Sign in' } } }));

  test.each(['/', '/settings', '/bills', '/patients/p1/brief'])('is asked to sign in at %s', async (address) => {
    await open(address);
    await waitFor(() => expect(screen).toHavePathname('/signin'));
  });

  test('can still ask for a new password', async () => {
    await open('/forgot');
    expect(await screen.findByText('Forgot password')).toBeTruthy();
  });
});

test('someone who is signed in does not see the sign-in page again', async () => {
  fakeApi({ 'GET /me': asha });
  await open('/signin');
  await waitFor(() => expect(screen).toHavePathname('/'));
});

test('an unknown link says so', async () => {
  fakeApi({ 'GET /me': { status: 401, body: { detail: 'Sign in' } } });
  await open('/nothing-here');
  expect(await screen.findByText('Page not found')).toBeTruthy();
});
