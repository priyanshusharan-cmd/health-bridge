export type Role = 'patient' | 'clinician';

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
  organization: { id: string; name: string; city: string } | null;
  is_demo: boolean;
  created_at: string;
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
  reasons: { kind: 'review' | 'flagged' | 'message' | 'prepare' | 'uploading' | 'instructions'; text: string; conversation_id?: string }[];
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
    id: string; name: string; email: string; initials: string; date_of_birth: string | null;
    sex: string | null; phone: string; language: string; age: number | null; online: boolean;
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
  coverage: { records_available: number; records_included: number; excluded: { id: string; title: string; reason: string }[]; shortened: { id: string; title: string; characters: number }[] };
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
  history: Pick<Brief, 'id' | 'status' | 'created_at' | 'created_by' | 'source_revision' | 'outdated_reason' | 'reviewed_at' | 'reviewed_by' | 'version'>[];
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
  records: { id: string; title: string; kind: string; date: string | null; patient_id: string; patient_name: string; snippet: string }[];
  messages: { id: string; conversation_id: string; text: string; author: string; patient_id: string; patient_name: string; created_at: string }[];
}
