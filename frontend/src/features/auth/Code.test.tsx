import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENDED, IdleGuard } from '../../components/idle';
import { AuthProvider, ME, useAuth } from '../../lib/auth';
import type { CodeStep, User } from '../../lib/types';
import { safeNext } from './useSignedIn';
import { EnterCode } from './Code';

const step: CodeStep = { step: 'login', method: 'email', to: 'me••••@example.com', resend_after: 30, in_log: false };

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

function show(answers: Response[]) {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
    return answers.shift()!;
  });
  const onDone = vi.fn();
  const onRestart = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <EnterCode step={step} onDone={onDone} onRestart={onRestart} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { sent, onDone, onRestart };
}

describe('entering a one-time code', () => {
  it('ignores spaces in a pasted code and sends it once complete', async () => {
    const { sent, onDone } = show([Response.json({ id: 'u1' })]);
    await userEvent.click(screen.getByLabelText('Do not ask on this device for 30 days'));
    await userEvent.click(screen.getByLabelText('6-digit code'));
    await userEvent.paste('123 456');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent).toEqual([{ url: '/api/v1/auth/code', body: { code: '123456', remember: true } }]);
  });

  it('clears a wrong code and says how many tries are left', async () => {
    const { onDone } = show([
      Response.json(
        {
          detail: 'That code is not right.',
          code: 'bad_code',
          fields: { code: 'That code is not right. 4 tries left.' },
        },
        { status: 422 },
      ),
    ]);
    await userEvent.type(screen.getByLabelText('6-digit code'), '111111');
    expect(await screen.findByText(/4 tries left/)).toBeInTheDocument();
    expect(screen.getByLabelText('6-digit code')).toHaveValue('');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('offers only a fresh start once the code is over', async () => {
    const { onRestart } = show([
      Response.json(
        { detail: 'Too many wrong codes. Start again to get a new one.', code: 'code_expired' },
        { status: 410 },
      ),
    ]);
    await userEvent.type(screen.getByLabelText('6-digit code'), '111111');
    await userEvent.click(await screen.findByRole('button', { name: 'Start again' }));
    expect(screen.queryByLabelText('6-digit code')).not.toBeInTheDocument();
    expect(onRestart).toHaveBeenCalled();
  });
});

describe('where to go after signing in', () => {
  it('stays inside the app', () => {
    expect(safeNext('/patients/p1?tab=visits')).toBe('/patients/p1?tab=visits');
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '', null])
      expect(safeNext(bad)).toBe('/');
  });
});

function Workplace() {
  return useAuth().user ? <IdleGuard /> : <h1>Sign in</h1>;
}

describe('an unattended screen', () => {
  it('warns, stays open when someone is there, and otherwise signs out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      urls.push(String(input));
      return Response.json({ ok: true });
    });
    const client = new QueryClient();
    client.setQueryData(ME, { id: 'u1', role: 'nurse' } as User);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AuthProvider>
            <Workplace />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const minutes = (n: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(n * 60_000);
      });

    await minutes(14.5);
    expect(screen.getByRole('dialog', { name: 'Still there?' })).toBeInTheDocument();
    await act(async () => {
      screen.getByRole('button', { name: 'Stay signed in' }).click();
    });
    await minutes(10);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(urls).toEqual([]);
    await minutes(5.2);
    expect(urls).toEqual(['/api/v1/auth/logout']);
    expect(sessionStorage.getItem(ENDED)).toBe('15');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
