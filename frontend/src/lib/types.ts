export type Role = 'patient' | 'clinician' | 'nurse' | 'reception' | 'lab' | 'admin';

export interface Person {
  id: string;
  name: string;
  role: Role;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  initials: string;
  language: string;
  date_of_birth: string | null;
  sex: 'female' | 'male' | 'other' | 'unspecified' | null;
  phone: string;
  specialty: string;
  department: string;
  is_admin: boolean;
  permissions: string[];
  organization: { id: string; name: string; city: string } | null;
  is_demo: boolean;
  two_step: boolean;
  two_step_required: boolean;
  created_at: string;
}

/** The API's answer when a one-time code is needed before someone is let in. */
export interface CodeStep {
  step: 'login' | 'register' | 'reset' | 'email';
  method: 'email' | 'app';
  to: string | null;
  resend_after: number;
  in_log: boolean;
}

export interface Language {
  code: string;
  name: string;
  region: string;
  direction: 'ltr' | 'rtl';
}

export type StepKey = 'intake' | 'records' | 'brief' | 'review' | 'instructions';
export type StepState = 'done' | 'current' | 'flag' | 'empty' | 'busy' | 'stale';

export interface Progress {
  steps: { key: StepKey; state: StepState }[];
  brief_status: BriefStatus | null;
  brief_id: string | null;
  conflicts: number;
  records: number;
  uploading: number;
  intake_reason: string | null;
  instruction: Instruction | null;
}

export interface PatientCard {
  patient: { id: string; name: string; initials: string; age: number | null; sex: string | null };
  progress: Progress;
  next_visit: { id: string; starts_at: string; mode: VisitMode; location: string; reason: string } | null;
  reasons: {
    kind: 'review' | 'flagged' | 'message' | 'prepare' | 'uploading' | 'instructions';
    text: string;
    conversation_id?: string;
  }[];
  score: number;
}

export interface TodayQueue {
  timezone: string;
  needs_you: PatientCard[];
  all_clear: PatientCard[];
  visits_today: (Appointment & { patient_name: string })[];
  counts: { patients: number; to_review: number; messages: number; visits_today: number };
}

export interface CareTeamMember {
  id: string;
  name: string;
  initials: string;
  specialty: string;
  online?: boolean;
}

export interface Overview {
  patient: {
    id: string;
    name: string;
    email: string;
    initials: string;
    date_of_birth: string | null;
    sex: string | null;
    phone: string;
    language: string;
    age: number | null;
    online: boolean;
  };
  card: PatientCard;
  care_team: CareTeamMember[];
  open_tasks: CareTask[];
  open_task_count: number;
  latest_vitals: Vital[];
  counts: { records: number; medications: number; allergies: number; unread_messages: number };
}

export interface Intake {
  id: string;
  patient_id: string;
  reason: string;
  duration: string;
  questions: string;
  language: string;
  created_at: string;
  updated_at: string;
  updated_by?: Person;
}

export interface RecordSummary {
  id: string;
  patient_id: string;
  title: string;
  kind: string;
  date: string | null;
  provider: string | null;
  media_type: string;
  size: number;
  method: string;
  created_at: string;
  uploaded_by: Person;
  version: number;
}

export interface RecordVersion {
  id: string;
  version: number;
  previous: Record<string, unknown>;
  changes: Record<string, unknown>;
  reason: string;
  author: Person;
  created_at: string;
}

export interface RecordDetail extends RecordSummary {
  text: string;
  truncated?: boolean;
  filename: string;
  has_file: boolean;
  pages: { page_number: number; method: string; length: number; warning?: string | null }[];
  warnings: string[];
  ocr_lang: string | null;
  versions: RecordVersion[];
  text_corrected?: boolean;
}

export interface UploadJob {
  id: string;
  patient_id: string;
  filename: string;
  size: number;
  state: 'queued' | 'processing' | 'done' | 'failed';
  progress: number;
  error: string | null;
  record_id: string | null;
  created_at: string;
}

export type BriefStatus = 'pending' | 'approved' | 'flagged' | 'outdated';

export interface Citation {
  source_id: string;
  source_type: 'record' | 'intake' | 'medication' | 'allergy' | 'vital';
  title: string;
  page: number | null;
  quote: string;
  start: number | null;
  end: number | null;
}

export interface BriefItem {
  text: string;
  attribution: 'patient_reported' | 'clinician_verified' | 'document' | 'measured';
  record_kind?: string;
  record_date?: string | null;
  citations: Citation[];
}

export interface BriefFlag {
  id: string;
  kind: 'conflict' | 'missing' | 'unverified' | 'extraction';
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  citations: Citation[];
}

export interface Brief {
  id: string;
  patient_id: string;
  version: number;
  status: BriefStatus;
  source_revision: number;
  sections: { key: string; label: string; items: BriefItem[] }[];
  flags: BriefFlag[];
  sources: { id: string; type: string; title: string; date?: string | null; provider?: string | null; kind?: string }[];
  coverage: {
    records_available: number;
    records_included: number;
    excluded: { id: string; title: string; reason: string }[];
    shortened: { id: string; title: string; characters: number }[];
  };
  engine: { mode: string; model: string | null; latency_ms: number };
  created_by: Person;
  created_at: string;
  reviews: { outcome: 'approved' | 'flagged'; note: string; confirmed_flags: string[]; reviewer: Person; at: string }[];
  reviewed_by?: Person;
  reviewed_at?: string;
  outdated_reason?: string;
}

export interface BriefState {
  brief: Brief | null;
  history: Pick<
    Brief,
    | 'id'
    | 'status'
    | 'created_at'
    | 'created_by'
    | 'source_revision'
    | 'outdated_reason'
    | 'reviewed_at'
    | 'reviewed_by'
    | 'version'
  >[];
  source_revision: number;
}

export interface Medication {
  id: string;
  patient_id: string;
  name: string;
  dose: string;
  schedule: [number, number, number];
  timing: 'before_food' | 'after_food' | 'with_food' | 'any';
  as_needed: boolean;
  started_on: string | null;
  notes: string;
  status: 'active' | 'stopped';
  source: 'patient_reported' | 'clinician_verified';
  verified_by: Person | null;
  created_by: Person;
  created_at: string;
}

export interface Allergy {
  id: string;
  patient_id: string;
  substance: string;
  reaction: string;
  severity: 'mild' | 'moderate' | 'severe' | 'unknown';
  source: 'patient_reported' | 'clinician_verified';
  verified_by: Person | null;
  created_at: string;
}

export type VitalType = 'blood_pressure' | 'heart_rate' | 'weight' | 'glucose' | 'temperature' | 'spo2';

export interface Vital {
  id: string;
  patient_id: string;
  type: VitalType;
  unit: string;
  value: number | null;
  systolic: number | null;
  diastolic: number | null;
  context: string;
  note: string;
  measured_at: string;
  recorded_by: Person;
}

export interface Instruction {
  id: string;
  patient_id: string;
  version: number;
  status: 'draft' | 'published' | 'superseded' | 'withdrawn';
  original: string;
  plain: string;
  language: string;
  translated: string;
  author: Person;
  created_at: string;
  published_at?: string;
  override_reason?: string | null;
  acknowledgement: { status: 'understood' | 'question'; at: string; question: string | null } | null;
  withdrawn: { by: Person; reason: string; at: string } | null;
  reassess?: boolean;
}

export interface CareTask {
  id: string;
  patient_id: string;
  title: string;
  detail: string;
  due_date: string | null;
  status: 'open' | 'done';
  instruction_id: string | null;
  created_by: Person;
  created_at: string;
  completed_at: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  author: Person;
  text: string;
  created_at: string;
}

export interface Conversation {
  id: string;
  patient_id: string;
  subject: string;
  status: 'open' | 'resolved';
  created_by: Person;
  created_at: string;
  last_message_at: string;
  last_message: { text: string; author: Person };
  unread: number;
  awaiting: 'clinician' | 'patient' | 'none';
  resolution: { by: { id: string; name: string }; note: string; at: string } | null;
  patient?: { name: string; initials: string };
  brief_id?: string | null;
  instruction_id?: string | null;
}

export interface Thread extends Conversation {
  messages: Message[];
  participants: (CareTeamMember & { role: Role })[];
}

export type VisitMode = 'in_person' | 'video';

export interface Appointment {
  id: string;
  patient_id: string;
  clinician_id: string;
  starts_at: string;
  ends_at: string;
  mode: VisitMode;
  location: string;
  reason: string;
  status: 'booked' | 'cancelled' | 'completed' | 'no_show';
  cancelled: { by: Person; reason: string; at: string } | null;
  patient?: { id: string; name: string; initials: string };
  clinician?: { id: string; name: string; initials: string; specialty: string };
}

export interface Availability {
  timezone: string;
  slot_minutes: number;
  location: string;
  video: boolean;
  in_person: boolean;
  windows: { weekday: number; start: string; end: string }[];
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  patient_id: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface ActivityEntry {
  id: string;
  actor: { id: string | null; name: string; role: string };
  action: string;
  detail: string;
  created_at: string;
}

export interface Invitation {
  id: string;
  email: string;
  name: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  created_at: string;
  expires_at: string;
  accepted_at?: string | null;
  url?: string;
  emailed?: boolean;
}

export interface SessionInfo {
  id: string;
  current: boolean;
  user_agent: string;
  ip: string;
  created_at: string;
  last_seen_at: string;
}

export interface SearchResults {
  patients: { id: string; name: string; initials: string; email: string }[];
  records: {
    id: string;
    title: string;
    kind: string;
    date: string | null;
    patient_id: string;
    patient_name: string;
    snippet: string;
  }[];
  messages: {
    id: string;
    conversation_id: string;
    text: string;
    author: string;
    patient_id: string;
    patient_name: string;
    created_at: string;
  }[];
}

export type StaffRole = 'clinician' | 'nurse' | 'reception' | 'lab' | 'admin';

/** Identity only: what the front desk, nurse and laboratory may see about a patient. */
export interface PatientIdentity {
  id: string;
  name: string;
  initials: string;
  phone: string;
  sex: string | null;
  date_of_birth: string | null;
  age: number | null;
  mrn: string | null;
  has_login: boolean;
  email: string;
  address: string;
  emergency_contact: string;
}

export type VisitStatus = 'waiting' | 'ready' | 'in_consult' | 'completed' | 'left';

export interface QueueCard {
  id: string;
  token: number;
  status: VisitStatus;
  kind: 'booked' | 'walk_in';
  urgent: boolean;
  complaint: string;
  day: string;
  arrived_at: string;
  ready_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  clinician: Person;
  triage: { note: string; by: Person; at: string } | null;
  left: { reason: string } | null;
  patient: PatientIdentity;
  invoice?: { id: string; status: InvoiceStatus; balance: number } | null;
}

export interface QueueDay {
  day: string;
  timezone: string;
  encounters: QueueCard[];
  expected: {
    id: string;
    starts_at: string;
    mode: VisitMode;
    reason: string;
    clinician_id: string;
    clinician_name: string;
    patient: PatientIdentity;
  }[];
  board_url: string | null;
}

export interface RxItem {
  name: string;
  dose: string;
  schedule: [number, number, number];
  timing: Medication['timing'];
  as_needed: boolean;
  days: number | null;
  notes: string;
}

export interface VisitNote {
  complaint: string;
  history: string;
  examination: string;
  assessment: string;
  plan: string;
  advice: string;
  diagnoses: { text: string; code: string; provisional: boolean }[];
  prescription: RxItem[];
  follow_up_on: string | null;
}

export interface AllergyMatch {
  medicine: string;
  allergy: string;
  reaction: string;
  severity: string;
}

export interface ClinicAddress {
  name: string;
  city: string;
  address: string;
  phone: string;
  registration_no: string;
}

export interface Encounter extends Omit<QueueCard, 'invoice'> {
  patient_id: string;
  clinician_id: string;
  note: VisitNote;
  note_rev: number;
  signed_by: Person | null;
  signed_at: string | null;
  addenda: { text: string; by: Person; at: string }[];
  orders: LabOrder[];
  vitals: Vital[];
  clinic: ClinicAddress;
  allergy_matches: AllergyMatch[];
  allergy_override: { reason: string; matches: AllergyMatch[] } | null;
}

export interface EncounterSummary {
  id: string;
  day: string;
  status: VisitStatus;
  clinician: Person;
  complaint: string;
  diagnoses: VisitNote['diagnoses'];
  medicines: string[];
  follow_up_on: string | null;
  signed_at: string | null;
}

export interface MyPlace {
  visit: {
    id: string;
    token: number;
    status: VisitStatus;
    arrived_at: string;
    clinician: Person;
    urgent: boolean;
    ahead: number;
    now_serving: number | null;
    clinic: string;
  } | null;
}

export interface LabOrder {
  id: string;
  patient_id: string;
  encounter_id: string;
  name: string;
  code: string;
  accession: string;
  status: 'ordered' | 'collected' | 'resulted' | 'released' | 'cancelled';
  urgent: boolean;
  note: string;
  ordered_by: Person;
  ordered_at: string;
  analytes?: { name: string; unit: string; interval: string }[];
  results: { name: string; value: string; unit: string; interval: string; flag: '' | 'L' | 'H' }[];
  comment: string;
  collected: { by: Person; at: string } | null;
  resulted: { by: Person; at: string } | null;
  released: { by: Person; at: string } | null;
  cancelled: { by: Person; reason: string; at: string } | null;
  record_id: string | null;
  patient?: Pick<PatientIdentity, 'id' | 'name' | 'initials' | 'age' | 'sex' | 'mrn'>;
}

export type InvoiceStatus = 'open' | 'part_paid' | 'paid' | 'void';

export interface Invoice {
  id: string;
  number: string;
  patient_id: string;
  encounter_id: string | null;
  items: {
    id: string;
    name: string;
    code: string;
    category: string;
    quantity: number;
    unit_price: number;
    amount: number;
  }[];
  subtotal: number;
  discount: number;
  discount_reason: string | null;
  total: number;
  paid: number;
  balance: number;
  status: InvoiceStatus;
  payments: {
    id: string;
    receipt: string;
    amount: number;
    method: string;
    reference: string;
    by: { name: string };
    at: string;
  }[];
  void: { by: string; reason: string; at: string } | null;
  created_at: string;
  patient?: PatientIdentity;
  clinic?: ClinicAddress;
}

export interface Service {
  id: string;
  code: string;
  name: string;
  category: 'consultation' | 'lab' | 'procedure' | 'other';
  price: number;
  clinician_id: string | null;
  analytes: { name: string; unit: string; low: number | null; high: number | null; female?: [number, number] | null }[];
  active: boolean;
}

export interface Doctor {
  id: string;
  name: string;
  initials: string;
  specialty: string;
  department: string;
  clinic: string;
}

export interface StaffMember {
  id: string;
  name: string;
  initials: string;
  email: string;
  role: StaffRole;
  department: string;
  specialty: string;
  is_admin: boolean;
  status: 'active' | 'deactivated';
  last_login_at: string | null;
  two_step: boolean;
}

export interface ClinicProfile extends ClinicAddress {
  id: string;
  departments: string[];
  board_key: string;
  require_two_step?: boolean;
}

export type SetupStep = 'details' | 'prices' | 'staff' | 'hours';

export interface ClinicSetup {
  steps: { key: SetupStep; done: boolean }[];
  /** Whether anyone has been checked in yet. */
  opened: boolean;
}

export interface Report {
  days: number;
  from: string;
  to: string;
  visits: {
    seen: number;
    left: number;
    no_show: number;
    walk_in: number;
    total: number;
    by_day: { day: string; seen: number; left: number }[];
  };
  median_wait: number | null;
  median_consult: number | null;
  doctors: { name: string; seen: number; median_wait: number | null }[];
  money: {
    by_method: { key: string; amount: number }[];
    by_day: { key: string; amount: number }[];
    collected: number;
    due: number;
    due_count: number;
  };
  services: { name: string; count: number; amount: number }[];
  patients: number;
  new_patients: number;
}
