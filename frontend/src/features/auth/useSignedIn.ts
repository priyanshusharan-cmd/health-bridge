import { useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../../lib/auth';
import type { User } from '../../lib/types';

/** Only ever continue to a page of this app: `//evil.example` is a valid address of another site. */
export function safeNext(next: string | null) {
  if (!next) return '/';
  const url = new URL(next, window.location.origin);
  return next.startsWith('/') && url.origin === window.location.origin ? url.pathname + url.search : '/';
}

export function useSignedIn() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (user: User) => {
    setUser(user);
    navigate(safeNext(params.get('next')), { replace: true });
  };
}
