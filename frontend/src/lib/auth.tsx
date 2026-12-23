import { hashKey, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ApiError, api, request, setTwoStepHandler, setUnauthenticatedHandler } from './api';
import type { User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  error: unknown;
  setUser: (user: User | null) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const WAKE_UP = 90_000; // the first request may have to wait for a sleeping server

export const ME = ['me'] as const;

/**
 * Take the person off the screen and drop everything that was loaded for them.
 * `qc.clear()` would also drop the query this provider is watching, and the page would never change.
 */
function forgetPerson(qc: QueryClient) {
  void qc.cancelQueries();
  qc.setQueryData(ME, null);
  qc.removeQueries({ predicate: (query) => query.queryHash !== hashKey(ME) });
  qc.getMutationCache().clear();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: async ({ signal }) => {
      try {
        return await request<User>('/me', { signal, timeoutMs: WAKE_UP });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });

  const setUser = useCallback(
    (user: User | null) => {
      if (user) qc.setQueryData(ME, user);
      else forgetPerson(qc);
    },
    [qc],
  );

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      toast.error('This device may still be signed in. Check the connection, reload the page and sign out again.', {
        duration: Infinity,
      });
    }
    forgetPerson(qc); // the screen is cleared either way
  }, [qc]);

  useEffect(() => {
    setUnauthenticatedHandler(() => {
      if (qc.getQueryData(ME)) forgetPerson(qc);
    });
    // The clinic may turn this on while someone is working: reload who they are, and the set-up page takes over.
    setTwoStepHandler(() => void qc.invalidateQueries({ queryKey: ME }));
  }, [qc]);

  const value = useMemo<AuthState>(
    () => ({ user: me.data ?? null, loading: me.isPending, error: me.error, setUser, signOut }),
    [me.data, me.isPending, me.error, setUser, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

export function useUser(): User {
  const { user } = useAuth();
  if (!user) throw new Error('useUser requires a signed-in user');
  return user;
}
