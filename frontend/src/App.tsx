import * as RTooltip from '@radix-ui/react-tooltip';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Suspense, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router';
import { Toaster } from 'sonner';
import { AppShell, Loading } from './components/shell';
import { ErrorState, PageHead } from './components/ui';
import { Join } from './features/auth/Join';
import { Register } from './features/auth/Register';
import { SignIn } from './features/auth/SignIn';
import { ForgotPassword } from './features/auth/Code';
import { safeNext } from './features/auth/useSignedIn';
import { SiteLayout } from './features/site/SiteLayout';
import { ApiError } from './lib/api';
import { AuthProvider, ME, useAuth, useUser } from './lib/auth';
import type { User } from './lib/types';
import {
  About,
  Billing,
  BillingInvoice,
  Bills,
  Board,
  ClinicDetails,
  ClinicOverview,
  ConsultRoom,
  Contact,
  Desk,
  Directory,
  DirectoryPatient,
  Help,
  Inbox,
  Invitations,
  InvoicePage,
  LabBench,
  MyCarePlan,
  MyHealth,
  MyRecord,
  MyRecords,
  NurseChart,
  NurseStation,
  PatientHome,
  PatientWorkspace,
  Patients,
  PriceList,
  Privacy,
  Schedule,
  SetUpRequired,
  Settings,
  StaffPage,
  Terms,
  Today,
  VisitDetails,
  VisitSummaryPage,
  Visits,
} from './screens';

const ABOVE_TABS = 'calc(78px + env(safe-area-inset-bottom))'; // the bottom bar on phones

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
  const qc = useQueryClient();
  const [savingCodes, setSavingCodes] = useState(false); // recovery codes are shown once: stay until they are saved
  if (loading) return <Loading />;
  if (error && !user)
    return (
      <div className="content">
        <ErrorState error={error} retry={() => window.location.reload()} />
      </div>
    );
  if (!user)
    return (
      <Navigate
        to={`/signin${location.pathname !== '/' ? `?next=${encodeURIComponent(location.pathname)}` : ''}`}
        replace
      />
    );
  if (savingCodes || (user.two_step_required && !user.two_step))
    return (
      <SetUpRequired
        onCodes={() => setSavingCodes(true)}
        onDone={() => qc.invalidateQueries({ queryKey: ME }).then(() => setSavingCodes(false))}
      />
    );
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const [params] = useSearchParams();
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />;
  return <>{children}</>;
}

function Start() {
  const user = useUser();
  switch (user.role) {
    case 'clinician':
      return <Today />;
    case 'nurse':
      return <NurseStation />;
    case 'lab':
      return <LabBench />;
    case 'reception':
      return <Navigate to="/desk" replace />;
    case 'admin':
      return <Navigate to="/clinic" replace />;
    default:
      return <PatientHome />;
  }
}

function Only({ when, children }: { when: (user: User) => boolean; children: ReactNode }) {
  return when(useUser()) ? <>{children}</> : <NotFound />;
}
const isDoctor = (u: User) => u.role === 'clinician';
const may = (area: string) => (u: User) => u.permissions.includes(area);
const isPatient = (u: User) => u.role === 'patient';

function NotFound() {
  return <PageHead title="Not found" sub="That page does not exist, or you do not have access to it." />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RTooltip.Provider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <AuthProvider>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route
                  path="/signin"
                  element={
                    <GuestOnly>
                      <SignIn />
                    </GuestOnly>
                  }
                />
                <Route
                  path="/register"
                  element={
                    <GuestOnly>
                      <Register />
                    </GuestOnly>
                  }
                />
                <Route
                  path="/forgot"
                  element={
                    <GuestOnly>
                      <ForgotPassword />
                    </GuestOnly>
                  }
                />
                <Route path="/join/:token" element={<Join />} />
                <Route path="/board/:key" element={<Board />} />
                <Route element={<SiteLayout />}>
                  <Route path="/about" element={<About />} />
                  <Route path="/help" element={<Help />} />
                  <Route path="/contact" element={<Contact />} />
                  <Route path="/terms" element={<Terms />} />
                  <Route path="/privacy" element={<Privacy />} />
                </Route>
                <Route
                  element={
                    <RequireUser>
                      <AppShell />
                    </RequireUser>
                  }
                >
                  <Route index element={<Start />} />
                  <Route path="settings" element={<Settings />} />
                  <Route
                    path="messages"
                    element={
                      <Only when={(u) => isPatient(u) || isDoctor(u)}>
                        <Inbox />
                      </Only>
                    }
                  />
                  <Route
                    path="messages/:cid"
                    element={
                      <Only when={(u) => isPatient(u) || isDoctor(u)}>
                        <Inbox />
                      </Only>
                    }
                  />
                  <Route
                    path="patients"
                    element={
                      <Only when={isDoctor}>
                        <Patients />
                      </Only>
                    }
                  />
                  <Route
                    path="patients/:pid/*"
                    element={
                      <Only when={isDoctor}>
                        <PatientWorkspace />
                      </Only>
                    }
                  />
                  <Route
                    path="schedule"
                    element={
                      <Only when={isDoctor}>
                        <Schedule />
                      </Only>
                    }
                  />
                  <Route
                    path="invitations"
                    element={
                      <Only when={isDoctor}>
                        <Invitations />
                      </Only>
                    }
                  />
                  <Route
                    path="visit"
                    element={
                      <Only when={isPatient}>
                        <VisitDetails />
                      </Only>
                    }
                  />
                  <Route
                    path="visits"
                    element={
                      <Only when={isPatient}>
                        <Visits />
                      </Only>
                    }
                  />
                  <Route
                    path="consult/:eid"
                    element={
                      <Only when={isDoctor}>
                        <ConsultRoom />
                      </Only>
                    }
                  />
                  <Route
                    path="chart/:pid"
                    element={
                      <Only when={may('care')}>
                        <NurseChart />
                      </Only>
                    }
                  />
                  <Route
                    path="desk"
                    element={
                      <Only when={may('desk')}>
                        <Desk />
                      </Only>
                    }
                  />
                  <Route
                    path="directory"
                    element={
                      <Only when={may('directory')}>
                        <Directory />
                      </Only>
                    }
                  />
                  <Route
                    path="directory/:pid"
                    element={
                      <Only when={may('directory')}>
                        <DirectoryPatient />
                      </Only>
                    }
                  />
                  <Route
                    path="billing"
                    element={
                      <Only when={may('billing')}>
                        <Billing />
                      </Only>
                    }
                  />
                  <Route
                    path="billing/:iid"
                    element={
                      <Only when={may('billing')}>
                        <BillingInvoice />
                      </Only>
                    }
                  />
                  <Route
                    path="clinic"
                    element={
                      <Only when={may('reports')}>
                        <ClinicOverview />
                      </Only>
                    }
                  />
                  <Route
                    path="clinic/details"
                    element={
                      <Only when={may('clinic')}>
                        <ClinicDetails />
                      </Only>
                    }
                  />
                  <Route
                    path="staff"
                    element={
                      <Only when={may('staff')}>
                        <StaffPage />
                      </Only>
                    }
                  />
                  <Route
                    path="prices"
                    element={
                      <Only when={may('catalogue')}>
                        <PriceList />
                      </Only>
                    }
                  />
                  <Route path="visits/:eid" element={<VisitSummaryPage />} />
                  <Route
                    path="records"
                    element={
                      <Only when={isPatient}>
                        <MyRecords />
                      </Only>
                    }
                  />
                  <Route
                    path="records/:rid"
                    element={
                      <Only when={isPatient}>
                        <MyRecord />
                      </Only>
                    }
                  />
                  <Route
                    path="health"
                    element={
                      <Only when={isPatient}>
                        <MyHealth />
                      </Only>
                    }
                  />
                  <Route
                    path="care-plan"
                    element={
                      <Only when={isPatient}>
                        <MyCarePlan />
                      </Only>
                    }
                  />
                  <Route
                    path="bills"
                    element={
                      <Only when={isPatient}>
                        <Bills />
                      </Only>
                    }
                  />
                  <Route
                    path="bills/:iid"
                    element={
                      <Only when={isPatient}>
                        <InvoicePage />
                      </Only>
                    }
                  />
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
        <Toaster position="bottom-right" closeButton mobileOffset={{ bottom: ABOVE_TABS, left: 12, right: 12 }} />
      </RTooltip.Provider>
    </QueryClientProvider>
  );
}
