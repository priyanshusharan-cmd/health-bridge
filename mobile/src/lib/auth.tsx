import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { User } from '@web/lib/types';
import { toast } from '@/ui';
import { ApiError, api, setSignedOutHandler } from './api';
import { forgetOpened } from './files';

const ME = ['me'] as const;

interface Auth {
  user: User | null;
  loading: boolean;
  error: unknown;
  retry: () => void;
  signedIn: (user: User) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

/** Nothing about the last person may stay on this phone for the next one. */
function forgetPerson(qc: QueryClient) {
  void qc.cancelQueries();
  qc.setQueryData(ME, null);
  qc.removeQueries({ predicate: (query) => query.queryKey[0] !== ME[0] });
  qc.getMutationCache().clear();
  forgetOpened();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ME,
    queryFn: async ({ signal }) => {
      try {
        return await api.get<User>('/me', signal);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    setSignedOutHandler(() => {
      if (qc.getQueryData(ME)) forgetPerson(qc);
    });
  }, [qc]);

  const value = useMemo<Auth>(
    () => ({
      user: data ?? null,
      loading: isPending,
      error,
      retry: () => void refetch(),
      signedIn: (user) => {
        qc.setQueryData(ME, user);
      },
      signOut: async () => {
        try {
          await api.post('/auth/logout');
        } catch {
          toast.error('This phone may still be signed in. Check the connection and sign out again.');
          return;
        }
        forgetPerson(qc);
      },
    }),
    [data, isPending, error, refetch, qc],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth outside AuthProvider');
  return auth;
}

export function useUser(): User {
  const { user } = useAuth();
  if (!user) throw new Error('useUser needs someone to be signed in');
  return user;
}
