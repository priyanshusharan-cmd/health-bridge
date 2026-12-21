import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { AuthProvider, useAuth } from './auth';

let signedIn = true;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  signedIn = true;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.endsWith('/auth/logout')) signedIn = false;
      const body = url.endsWith('/me') ? { name: 'Anitha Reddy' } : { patient: 'Kabir Mehta' };
      return Promise.resolve(
        new Response(JSON.stringify(body), { status: signedIn || url.endsWith('/logout') ? 200 : 401 }),
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function Chart() {
  const { data } = useQuery({ queryKey: ['chart'], queryFn: () => api.get<{ patient: string }>('/chart') });
  return <p>{data?.patient}</p>;
}

function Screen() {
  const { user, signOut } = useAuth();
  if (!user) return <h1>Sign in</h1>;
  return (
    <>
      <h1>{user.name}</h1>
      <Chart />
      <button onClick={() => void signOut()}>Sign out</button>
      <button onClick={() => void api.get('/anything').catch(() => {})}>Ask the server</button>
    </>
  );
}

function open() {
  const qc = client();
  render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <Screen />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return qc;
}

it('leaves the screen and forgets patient information after signing out', async () => {
  const qc = open();
  expect(await screen.findByText('Kabir Mehta')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  expect(screen.queryByText('Kabir Mehta')).not.toBeInTheDocument();
  expect(qc.getQueryData(['chart'])).toBeUndefined();
});

it('leaves the screen when the server says the session is over', async () => {
  const qc = open();
  expect(await screen.findByText('Kabir Mehta')).toBeInTheDocument();
  signedIn = false; // signed out on another device
  await userEvent.click(screen.getByRole('button', { name: 'Ask the server' }));
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  expect(qc.getQueryData(['chart'])).toBeUndefined();
});

it('says so when signing out could not reach the server', async () => {
  open();
  await screen.findByText('Kabir Mehta');
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('offline'))),
  );
  const warn = vi.spyOn(toast, 'error');
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(/may still be signed in/), expect.anything());
});
