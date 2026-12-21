import { lazy, type ReactNode } from 'react';

/** Each screen is downloaded when it is first opened. */
const screen = <Name extends string>(load: () => Promise<Record<Name, () => ReactNode>>, name: Name) =>
  lazy(() => load().then((module) => ({ default: module[name] })));

// Account
export const Settings = screen(() => import('./features/account/Settings'), 'Settings');
export const SetUpRequired = lazy(() =>
  import('./features/account/TwoStep').then((m) => ({ default: m.SetUpRequired })),
);

// Patient
export const PatientHome = screen(() => import('./features/patient/Home'), 'PatientHome');
export const VisitDetails = screen(() => import('./features/patient/VisitDetails'), 'VisitDetails');
export const Visits = screen(() => import('./features/patient/Visits'), 'Visits');
export const Bills = screen(() => import('./features/patient/Bills'), 'Bills');
export const MyRecords = screen(() => import('./features/patient/MyRecord'), 'MyRecords');
export const MyRecord = screen(() => import('./features/patient/MyRecord'), 'MyRecord');
export const MyHealth = screen(() => import('./features/patient/MyRecord'), 'MyHealth');
export const MyCarePlan = screen(() => import('./features/patient/MyRecord'), 'MyCarePlan');

// Doctor
export const Today = screen(() => import('./features/clinician/Today'), 'Today');
export const Patients = screen(() => import('./features/clinician/Patients'), 'Patients');
export const PatientWorkspace = screen(() => import('./features/clinician/Patient'), 'PatientWorkspace');
export const Schedule = screen(() => import('./features/clinician/Schedule'), 'Schedule');
export const Invitations = screen(() => import('./features/clinician/Invitations'), 'Invitations');
export const ConsultRoom = screen(() => import('./features/clinician/Consult'), 'ConsultRoom');

// Front desk, nurse, laboratory
export const Desk = screen(() => import('./features/staff/Desk'), 'Desk');
export const Directory = screen(() => import('./features/staff/Directory'), 'Directory');
export const DirectoryPatient = screen(() => import('./features/staff/DirectoryPatient'), 'DirectoryPatient');
export const Billing = screen(() => import('./features/staff/Billing'), 'Billing');
export const BillingInvoice = screen(() => import('./features/staff/BillingInvoice'), 'BillingInvoice');
export const NurseStation = screen(() => import('./features/staff/NurseStation'), 'NurseStation');
export const NurseChart = screen(() => import('./features/staff/NurseChart'), 'NurseChart');
export const LabBench = screen(() => import('./features/staff/LabBench'), 'LabBench');
export const Board = screen(() => import('./features/staff/Board'), 'Board');

// Administrator
export const ClinicOverview = screen(() => import('./features/staff/ClinicOverview'), 'ClinicOverview');
export const StaffPage = screen(() => import('./features/staff/StaffPage'), 'StaffPage');
export const PriceList = screen(() => import('./features/staff/PriceList'), 'PriceList');
export const ClinicDetails = screen(() => import('./features/staff/ClinicDetails'), 'ClinicDetails');

// More than one role
export const Inbox = screen(() => import('./features/shared/Messages'), 'Inbox');
export const VisitSummaryPage = screen(() => import('./features/shared/Documents'), 'VisitSummaryPage');
export const InvoicePage = screen(() => import('./features/shared/Documents'), 'InvoicePage');

// Open to everyone
export const About = screen(() => import('./features/site/About'), 'About');
export const Help = screen(() => import('./features/site/Help'), 'Help');
export const Contact = screen(() => import('./features/site/Contact'), 'Contact');
export const Terms = screen(() => import('./features/site/Document'), 'Terms');
export const Privacy = screen(() => import('./features/site/Document'), 'Privacy');
