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
const Today = lazy(() => import('./features/clinician/Today').then((m) => ({ default: m.Today })));
const PatientWorkspace = lazy(() => import('./features/clinician/Patient').then((m) => ({ default: m.PatientWorkspace })));
const Patients = lazy(() => import('./features/clinician/Clinic').then((m) => ({ default: m.Patients })));
const Schedule = lazy(() => import('./features/clinician/Clinic').then((m) => ({ default: m.Schedule })));
const Invitations = lazy(() => import('./features/clinician/Clinic').then((m) => ({ default: m.Invitations })));
const Inbox = lazy(() => import('./features/shared/Messages').then((m) => ({ default: m.Inbox })));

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
  if (user.role === 'clinician') return <Today />;
  return <PageHead title="Home" sub={`Signed in as ${user.name}`} />;
}

function ClinicianOnly({ children }: { children: ReactNode }) {
  const user = useUser();
  return user.role === 'clinician' ? <>{children}</> : <NotFound />;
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
                  <Route path="messages" element={<Inbox />} />
                  <Route path="messages/:cid" element={<Inbox />} />
                  <Route path="patients" element={<ClinicianOnly><Patients /></ClinicianOnly>} />
                  <Route path="patients/:pid/*" element={<ClinicianOnly><PatientWorkspace /></ClinicianOnly>} />
                  <Route path="schedule" element={<ClinicianOnly><Schedule /></ClinicianOnly>} />
                  <Route path="invitations" element={<ClinicianOnly><Invitations /></ClinicianOnly>} />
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
