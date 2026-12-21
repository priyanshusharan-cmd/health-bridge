import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from './api';
import type {
  ActivityEntry,
  Allergy,
  Appointment,
  Availability,
  BriefState,
  CareTask,
  ClinicSetup,
  Conversation,
  Doctor,
  Encounter,
  EncounterSummary,
  Instruction,
  Intake,
  Invitation,
  Invoice,
  LabOrder,
  Language,
  Medication,
  MyPlace,
  Notification,
  Overview,
  PatientCard,
  QueueDay,
  RecordDetail,
  RecordSummary,
  SearchResults,
  Service,
  SessionInfo,
  Thread,
  TodayQueue,
  UploadJob,
  Vital,
} from './types';

export const keys = {
  today: ['today'] as const,
  patients: ['patients'] as const,
  inbox: (status: string) => ['inbox', status] as const,
  thread: (id: string) => ['thread', id] as const,
  notifications: ['notifications'] as const,
  languages: ['languages'] as const,
  schedule: (start: string) => ['schedule', start] as const,
  availability: ['availability'] as const,
  invitations: ['invitations'] as const,
  sessions: ['sessions'] as const,
  record: (id: string) => ['record', id] as const,
  search: (q: string) => ['search', q] as const,
  patient: (pid: string) => ['patient', pid] as const,
  area: (pid: string, area: string) => ['patient', pid, area] as const,
};

export function useToday(enabled = true) {
  return useQuery({
    queryKey: keys.today,
    queryFn: ({ signal }) => api.get<TodayQueue>('/today', signal),
    enabled,
    refetchInterval: 60_000,
  });
}

export function usePatients() {
  return useQuery({ queryKey: keys.patients, queryFn: ({ signal }) => api.get<PatientCard[]>('/patients', signal) });
}

export function useOverview(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'overview'),
    queryFn: ({ signal }) => api.get<Overview>(`/patients/${pid}/overview`, signal),
  });
}

export function useIntake(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'intake'),
    queryFn: ({ signal }) => api.get<{ current: Intake | null; history: Intake[] }>(`/patients/${pid}/intake`, signal),
  });
}

export function useRecords(pid: string, q = '', kind = '') {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (kind) params.set('kind', kind);
  return useQuery({
    queryKey: [...keys.area(pid, 'records'), q, kind],
    queryFn: ({ signal }) =>
      api.get<{ records: RecordSummary[]; uploads: UploadJob[]; kinds: string[] }>(
        `/patients/${pid}/records?${params}`,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useRecord(id: string) {
  return useQuery({
    queryKey: keys.record(id),
    queryFn: ({ signal }) => api.get<RecordDetail>(`/records/${id}`, signal),
  });
}

export function useBrief(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'brief'),
    queryFn: ({ signal }) => api.get<BriefState>(`/patients/${pid}/brief`, signal),
  });
}

export function useMedications(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'medications'),
    queryFn: ({ signal }) => api.get<Medication[]>(`/patients/${pid}/medications`, signal),
  });
}

export function useAllergies(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'allergies'),
    queryFn: ({ signal }) => api.get<Allergy[]>(`/patients/${pid}/allergies`, signal),
  });
}

export function useVitals(pid: string, days = 90) {
  return useQuery({
    queryKey: [...keys.area(pid, 'vitals'), days],
    queryFn: ({ signal }) =>
      api.get<{ readings: Vital[]; units: Record<string, string> }>(`/patients/${pid}/vitals?days=${days}`, signal),
  });
}

export function useInstructions(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'instructions'),
    queryFn: ({ signal }) => api.get<Instruction[]>(`/patients/${pid}/instructions`, signal),
  });
}

export function useTasks(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'tasks'),
    queryFn: ({ signal }) => api.get<CareTask[]>(`/patients/${pid}/tasks`, signal),
  });
}

export function useAppointments(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'appointments'),
    queryFn: ({ signal }) =>
      api.get<{
        appointments: Appointment[];
        care_team: { id: string; name: string; initials: string; specialty: string }[];
      }>(`/patients/${pid}/appointments`, signal),
  });
}

export function usePatientConversations(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'conversations'),
    queryFn: ({ signal }) => api.get<Conversation[]>(`/patients/${pid}/conversations`, signal),
  });
}

export function useActivity(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'activity'),
    queryFn: ({ signal }) => api.get<ActivityEntry[]>(`/patients/${pid}/activity?limit=100`, signal),
  });
}

export function useInbox(status: 'open' | 'resolved' | 'all' = 'open', enabled = true) {
  return useQuery({
    enabled,
    queryKey: keys.inbox(status),
    queryFn: ({ signal }) => api.get<Conversation[]>(`/conversations?status=${status}`, signal),
  });
}

export function useThread(id: string | undefined) {
  return useQuery({
    queryKey: keys.thread(id ?? ''),
    queryFn: ({ signal }) => api.get<Thread>(`/conversations/${id}`, signal),
    enabled: !!id,
  });
}

export function useNotifications() {
  return useQuery({
    queryKey: keys.notifications,
    queryFn: ({ signal }) => api.get<{ items: Notification[]; unread: number }>('/notifications', signal),
    refetchInterval: 120_000,
  });
}

export function useLanguages() {
  return useQuery({
    queryKey: keys.languages,
    queryFn: ({ signal }) => api.get<Language[]>('/languages', signal),
    staleTime: Infinity,
  });
}

export function useSchedule(start: string, days = 7) {
  return useQuery({
    queryKey: [...keys.schedule(start), days],
    queryFn: ({ signal }) =>
      api.get<{ timezone: string; appointments: Appointment[]; slots: string[]; availability: Availability }>(
        `/schedule?start=${start}&days=${days}`,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useAvailability() {
  return useQuery({
    queryKey: keys.availability,
    queryFn: ({ signal }) => api.get<Availability>('/me/availability', signal),
  });
}

export function useSlots(clinicianId: string | undefined) {
  return useQuery({
    queryKey: ['slots', clinicianId],
    queryFn: ({ signal }) =>
      api.get<{ timezone: string; slot_minutes: number; location: string; modes: string[]; slots: string[] }>(
        `/clinicians/${clinicianId}/slots?days=21`,
        signal,
      ),
    enabled: !!clinicianId,
  });
}

export function useInvitations() {
  return useQuery({
    queryKey: keys.invitations,
    queryFn: ({ signal }) => api.get<Invitation[]>('/invitations', signal),
  });
}

export function useSessions() {
  return useQuery({ queryKey: keys.sessions, queryFn: ({ signal }) => api.get<SessionInfo[]>('/me/sessions', signal) });
}

export function useSearch(q: string) {
  return useQuery({
    queryKey: keys.search(q),
    queryFn: ({ signal }) => api.get<SearchResults>(`/search?q=${encodeURIComponent(q)}`, signal),
    enabled: q.trim().length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

export function useMyPlace(enabled = true) {
  return useQuery({
    queryKey: ['queue', 'mine'],
    queryFn: ({ signal }) => api.get<MyPlace>('/me/queue', signal),
    enabled,
    refetchInterval: 45_000,
  });
}

export function useQueue(enabled = true) {
  return useQuery({
    queryKey: ['queue', 'today'],
    queryFn: ({ signal }) => api.get<QueueDay>('/queue', signal),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useEncounter(id: string) {
  return useQuery({
    queryKey: ['encounter', id],
    queryFn: ({ signal }) => api.get<Encounter>(`/encounters/${id}`, signal),
  });
}

export function useEncounters(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'visits'),
    queryFn: ({ signal }) => api.get<EncounterSummary[]>(`/patients/${pid}/encounters`, signal),
  });
}

export function useDoctors() {
  return useQuery({
    queryKey: ['doctors'],
    queryFn: ({ signal }) => api.get<Doctor[]>('/doctors', signal),
    staleTime: 60_000,
  });
}

export function usePatientInvoices(pid: string) {
  return useQuery({
    queryKey: keys.area(pid, 'invoices'),
    queryFn: ({ signal }) => api.get<Invoice[]>(`/patients/${pid}/invoices`, signal),
  });
}

export function useInvoice(id: string) {
  return useQuery({ queryKey: ['invoice', id], queryFn: ({ signal }) => api.get<Invoice>(`/invoices/${id}`, signal) });
}

export function useServices() {
  return useQuery({ queryKey: ['services'], queryFn: ({ signal }) => api.get<Service[]>('/services', signal) });
}

export function useLabOrders(view: 'open' | 'released' | 'cancelled') {
  return useQuery({
    queryKey: ['lab', view],
    queryFn: ({ signal }) => api.get<LabOrder[]>(`/lab/orders?view=${view}`, signal),
    refetchInterval: 60_000,
  });
}

/** A mutation that toasts on success, shows the API's message on failure and refreshes the given keys. */
export function useAction<TVars = void, TResult = unknown>(
  fn: (vars: TVars) => Promise<TResult>,
  opts: {
    success?: string | ((r: TResult, v: TVars) => string | undefined);
    invalidate?: QueryKey[];
    onSuccess?: (r: TResult, v: TVars) => void;
    quietError?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      for (const key of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: key });
      const message = typeof opts.success === 'function' ? opts.success(result, vars) : opts.success;
      if (message) toast.success(message);
      opts.onSuccess?.(result, vars);
    },
    onError: (err) => {
      if (!opts.quietError) toast.error(errorMessage(err) || 'That did not work.');
    },
  });
}

/** What a new clinic still has to fill in. */
export const useClinicSetup = (enabled: boolean) =>
  useQuery({ queryKey: ['clinic', 'setup'], queryFn: () => api.get<ClinicSetup>('/clinic/setup'), enabled });
