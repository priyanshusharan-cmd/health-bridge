import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import SignIn from '@/app/signin';
import { useAuth } from '@/lib/auth';
import { asha, fakeApi, show } from '@/test/render';
import { Text } from '@/ui';

const signedOut = { status: 401, body: { detail: 'Sign in to continue.', code: 'unauthenticated' } };
const base = {
  'GET /me': signedOut,
  'GET /auth/options': { sign_up: true, password_reset: true },
  'GET /demo/roles': [],
};
const byEmail = { step: 'login', method: 'email', to: 'a***@home.example', resend_after: 30, in_log: false };

function Who() {
  const { user } = useAuth();
  return user ? <Text>Signed in as {user.name}</Text> : <SignIn />;
}

async function fillIn() {
  await fireEvent.changeText(await screen.findByLabelText('Email'), ' asha@home.example ');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'a long enough phrase');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

test('email and password sign someone in, without the spaces a keyboard adds', async () => {
  const calls = fakeApi({ ...base, 'POST /auth/login': asha });
  await show(<Who />);
  await fillIn();
  expect(await screen.findByText('Signed in as Asha Rao')).toBeTruthy();
  expect(calls.find((c) => c.path === '/auth/login')?.body).toEqual({
    email: 'asha@home.example',
    password: 'a long enough phrase',
  });
});

test('a wrong password says so and lets the person try again', async () => {
  fakeApi({
    ...base,
    'POST /auth/login': { status: 401, body: { detail: 'Incorrect email or password.', code: 'bad_credentials' } },
  });
  await show(<Who />);
  await fillIn();
  expect(await screen.findByText('Incorrect email or password.')).toBeTruthy();
  expect(screen.getByLabelText('Email').props.value).toBe(' asha@home.example ');
});

test('a new phone asks for the code, and six digits are enough to send it', async () => {
  const calls = fakeApi({ ...base, 'POST /auth/login': byEmail, 'POST /auth/code': asha });
  await show(<Who />);
  await fillIn();
  await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '123 456');
  await waitFor(() => expect(screen.getByText('Signed in as Asha Rao')).toBeTruthy());
  expect(calls.find((c) => c.path === '/auth/code')?.body).toEqual({ code: '123456', remember: false });
});

test('an expired code offers a fresh start instead of a dead end', async () => {
  fakeApi({
    ...base,
    'POST /auth/login': byEmail,
    'POST /auth/code': { status: 410, body: { detail: 'That code has expired.', code: 'code_expired' } },
  });
  await show(<Who />);
  await fillIn();
  await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '123456');
  await fireEvent.press(await screen.findByRole('button', { name: 'Start again' }));
  expect(await screen.findByLabelText('Email')).toBeTruthy();
});
