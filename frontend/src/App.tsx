import * as RTooltip from '@radix-ui/react-tooltip';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Toaster } from 'sonner';
import { AppShell, Loading } from './components/shell';
import { ErrorState, PageHead } from './components/ui';
import { Join, Register, SignIn } from './features/auth/AuthPages';
import { ForgotPassword } from './features/auth/Code';
import { SiteLayout } from './features/site/SiteLayout';
import { ApiError } from './lib/api';
import { AuthProvider, ME, useAuth, useUser } from './lib/auth';
import type { User } from './lib/types';

const Settings = lazy(() => import('./features/account/Settings').then((m) => ({ default: m.Settings })));
const SetUpRequired = lazy(() => import('./features/account/TwoStep').then((m) => ({ default: m.SetUpRequired })));
const Today = lazy(() => import('./features/clinician/Today').then((m) => ({ default: m.Today })));
const PatientWorkspace = lazy(() =>
  import('./features/clinician/Patient').then((m) => ({ default: m.PatientWorkspace })),
);
const Patients = lazy(() => import('./features/clinician/Clinic').then((m) => ({ default: m.Patients })));
const Schedule = lazy(() => import('./features/clinician/Clinic').then((m) => ({ default: m.Schedule })));
const Invitations = lazy(() => import('./features/clinician/Clinic').then((m) => ({ default: m.Invitations })));
const Inbox = lazy(() => import('./features/shared/Messages').then((m) => ({ default: m.Inbox })));

const page = <K extends string>(load: () => Promise<Record<K, () => ReactNode>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const patientPages = () => import('./features/patient/Pages');
const documents = () => import('./features/shared/Documents');
const PatientHome = page(patientPages, 'PatientHome');
const VisitDetails = page(patientPages, 'VisitDetails');
const Visits = page(patientPages, 'Visits');
const Bills = page(patientPages, 'Bills');
const MyRecords = page(patientPages, 'MyRecords');
const MyRecord = page(patientPages, 'MyRecord');
const MyHealth = page(patientPages, 'MyHealth');
const MyCarePlan = page(patientPages, 'MyCarePlan');
const desk = () => import('./features/staff/Desk');
const rooms = () => import('./features/staff/Rooms');
const admin = () => import('./features/staff/Admin');
const Desk = page(desk, 'Desk');
const Directory = page(desk, 'Directory');
const DirectoryPatient = page(desk, 'DirectoryPatient');
const Billing = page(desk, 'Billing');
const BillingInvoice = page(desk, 'BillingInvoice');
const NurseStation = page(rooms, 'NurseStation');
const LabBench = page(rooms, 'LabBench');
const Board = page(rooms, 'Board');
const ClinicOverview = page(admin, 'ClinicOverview');
const StaffPage = page(admin, 'StaffPage');
const PriceList = page(admin, 'PriceList');
const ClinicDetails = page(admin, 'ClinicDetails');
const ConsultRoom = page(() => import('./features/clinician/Consult'), 'ConsultRoom');
const NurseChart = page(() => import('./features/staff/NurseChart'), 'NurseChart');
const VisitSummaryPage = page(documents, 'VisitSummaryPage');
const InvoicePage = page(documents, 'InvoicePage');

const About = page(() => import('./features/site/About'), 'About');
const Help = page(() => import('./features/site/Help'), 'Help');
const Contact = page(() => import('./features/site/Contact'), 'Contact');
const policies = () => import('./features/site/Document');
const Terms = page(policies, 'Terms');
const Privacy = page(policies, 'Privacy');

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
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (user) return <Navigate to="/" replace />;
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
        <BrowserRouter>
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
        <Toaster position="bottom-right" closeButton />
      </RTooltip.Provider>
    </QueryClientProvider>
  );
}
