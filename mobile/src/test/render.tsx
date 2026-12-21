import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { User } from '@web/lib/types';
import { AuthProvider, useAuth } from '@/lib/auth';

export const asha: User = {
  id: 'p1',
  name: 'Asha Rao',
  email: 'asha@home.example',
  role: 'patient',
  initials: 'AR',
  language: 'en',
  date_of_birth: '1992-03-14',
  sex: 'female',
  phone: '',
  specialty: '',
  department: '',
  is_admin: false,
  permissions: [],
  organization: null,
  is_demo: false,
  two_step: false,
  two_step_required: false,
  created_at: '2026-01-01T00:00:00Z',
};

export const meera: User = {
  ...asha,
  id: 'd1',
  name: 'Dr. Meera Shah',
  email: 'meera@clinic.example',
  role: 'clinician',
  initials: 'MS',
  specialty: 'General medicine',
  permissions: ['directory', 'queue', 'consult', 'triage'],
  organization: { id: 'o1', name: 'Greenleaf Clinic' } as User['organization'],
};

type Answer = unknown | { status: number; body: unknown };
type Calls = { method: string; path: string; body: unknown }[];

/** Answers the API from a table of "METHOD /path", and keeps a list of what was asked. */
export function fakeApi(answers: Record<string, Answer>): Calls {
  const calls: Calls = [];
  global.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).split('/api/v1')[1];
    calls.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    const found = answers[`${method} ${path}`] ?? { status: 404, body: { detail: `No answer for ${method} ${path}` } };
    const failed = typeof found === 'object' && found !== null && 'status' in found && 'body' in found;
    const status = failed ? (found as { status: number }).status : 200;
    const body = failed ? (found as { body: unknown }).body : found;
    return { ok: status < 400, status, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return calls;
}

const EDGES = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

/** Waits for the answer to "who am I" the way the app does, so a screen can count on someone being signed in. */
function OnceKnown({ children }: { children: ReactElement }) {
  return useAuth().loading ? null : children;
}

export async function show(screen: ReactElement) {
  const forever = { gcTime: Infinity }; // no clean-up timers, which would keep the test run from ending
  const client = new QueryClient({ defaultOptions: { queries: { ...forever, retry: false }, mutations: forever } });
  return render(
    <SafeAreaProvider initialMetrics={EDGES}>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <OnceKnown>{screen}</OnceKnown>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}
