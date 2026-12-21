import * as RTooltip from '@radix-ui/react-tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Toaster } from 'sonner';
import { AppShell, Loading } from './components/shell';
import { ErrorState, PageHead } from './components/ui';
import { Join, Register, SignIn } from './features/auth/AuthPages';
import { ApiError } from './lib/api';
import { AuthProvider, useAuth, useUser } from './lib/auth';

const Settings = lazy(() => import('./features/account/Settings').then((m) => ({ default: m.Settings })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function RequireUser({ children }: { children: ReactNode }) {
  const { user, loading, error } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (error && !user) return <div className="content"><ErrorState error={error} retry={() => window.location.reload()} /></div>;
  if (!user) return <Navigate to={`/signin${location.pathname !== '/' ? `?next=${encodeURIComponent(location.pathname)}` : ''}`} replace />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Start() {
  const user = useUser();
  return <PageHead title={user.role === 'clinician' ? 'Today' : 'Home'} sub={`Signed in as ${user.name}`} />;
}

function NotFound() {
  return <PageHead title="Not found" sub="That page does not exist, or you do not have access to it." />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RTooltip.Provider>
        <BrowserRouter>
          <AuthProvider>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/signin" element={<GuestOnly><SignIn /></GuestOnly>} />
                <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
                <Route path="/join/:token" element={<Join />} />
                <Route element={<RequireUser><AppShell /></RequireUser>}>
                  <Route index element={<Start />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
        <Toaster position="bottom-right" closeButton />
      </RTooltip.Provider>
    </QueryClientProvider>
  );
}
