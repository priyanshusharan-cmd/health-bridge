import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { keys } from '@web/lib/keys';
import type {
  Allergy,
  Appointment,
  Availability,
  BriefState,
  CareTask,
  Conversation,
  Doctor,
  Encounter,
  EncounterSummary,
  Instruction,
  Intake,
  Invoice,
  Language,
  Medication,
  MyPlace,
  Notification,
  Overview,
  PatientCard,
  QueueDay,
  RecordDetail,
  RecordSummary,
  SessionInfo,
  Thread,
  TodayQueue,
  UploadJob,
  Vital,
} from '@web/lib/types';
import { toast } from '@/ui';
import { api, errorMessage } from './api';

export { keys };

/** How often a screen that is open asks again. The website is told of changes; a phone asks, which costs less battery. */
const LIVE = 20_000;
const WHILE_TALKING = 5_000;
const WHILE_READING = 2_500; // a new document is being read

const get =
  <T>(path: string) =>
  ({ signal }: { signal: AbortSignal }) =>
    api.get<T>(path, signal);

export const useOverview = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'overview'), queryFn: get<Overview>(`/patients/${pid}/overview`) });

export const useMyPlace = () =>
  useQuery({ queryKey: ['queue', 'mine'], queryFn: get<MyPlace>('/me/queue'), refetchInterval: LIVE });

export const useIntake = (pid: string) =>
  useQuery({
    queryKey: keys.area(pid, 'intake'),
    queryFn: get<{ current: Intake | null; history: Intake[] }>(`/patients/${pid}/intake`),
  });

export const useRecords = (pid: string, q = '', kind = '') =>
  useQuery({
    queryKey: [...keys.area(pid, 'records'), q, kind],
    queryFn: get<{ records: RecordSummary[]; uploads: UploadJob[]; kinds: string[] }>(
      `/patients/${pid}/records?${new URLSearchParams({ q, kind })}`,
    ),
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.uploads.some((job) => job.state !== 'failed') ? WHILE_READING : false,
  });

export const useRecord = (id: string) =>
  useQuery({ queryKey: keys.record(id), queryFn: get<RecordDetail>(`/records/${id}`) });

export const useMedications = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'medications'), queryFn: get<Medication[]>(`/patients/${pid}/medications`) });

export const useAllergies = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'allergies'), queryFn: get<Allergy[]>(`/patients/${pid}/allergies`) });

export const useVitals = (pid: string, days: number) =>
  useQuery({
    queryKey: [...keys.area(pid, 'vitals'), days],
    queryFn: get<{ readings: Vital[] }>(`/patients/${pid}/vitals?days=${days}`),
    placeholderData: keepPreviousData,
  });

export const useInstructions = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'instructions'), queryFn: get<Instruction[]>(`/patients/${pid}/instructions`) });

export const useTasks = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'tasks'), queryFn: get<CareTask[]>(`/patients/${pid}/tasks`) });

export const useAppointments = (pid: string) =>
  useQuery({
    queryKey: keys.area(pid, 'appointments'),
    queryFn: get<{ appointments: Appointment[] }>(`/patients/${pid}/appointments`),
  });

export const useEncounters = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'visits'), queryFn: get<EncounterSummary[]>(`/patients/${pid}/encounters`) });

export const useInvoices = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'invoices'), queryFn: get<Invoice[]>(`/patients/${pid}/invoices`) });

export const useEncounter = (id: string) =>
  useQuery({ queryKey: ['encounter', id], queryFn: get<Encounter>(`/encounters/${id}`) });

export const useInvoice = (id: string) =>
  useQuery({ queryKey: ['invoice', id], queryFn: get<Invoice>(`/invoices/${id}`) });

export const useDoctors = () => useQuery({ queryKey: ['doctors'], queryFn: get<Doctor[]>('/doctors') });

export interface OpenTimes {
  timezone: string;
  slot_minutes: number;
  location: string;
  modes: ('in_person' | 'video')[];
  slots: string[];
}

export const useSlots = (doctorId: string | undefined) =>
  useQuery({
    queryKey: ['slots', doctorId],
    queryFn: get<OpenTimes>(`/clinicians/${doctorId}/slots?days=21`),
    enabled: !!doctorId,
  });

export const useLanguages = () =>
  useQuery({ queryKey: keys.languages, queryFn: get<Language[]>('/languages'), staleTime: Infinity });

export const useInbox = (status: 'open' | 'resolved' = 'open', enabled = true) =>
  useQuery({
    queryKey: keys.inbox(status),
    queryFn: get<Conversation[]>(`/conversations?status=${status}`),
    refetchInterval: LIVE,
    placeholderData: keepPreviousData,
    enabled,
  });

/** An open conversation is asked for more often: someone may be answering right now. */
export const useThread = (id: string) =>
  useQuery({
    queryKey: keys.thread(id),
    queryFn: get<Thread>(`/conversations/${id}`),
    refetchInterval: WHILE_TALKING,
  });

export const usePatientConversations = (pid: string) =>
  useQuery({
    queryKey: keys.area(pid, 'conversations'),
    queryFn: get<Conversation[]>(`/patients/${pid}/conversations`),
  });

export const useToday = () =>
  useQuery({ queryKey: keys.today, queryFn: get<TodayQueue>('/today'), refetchInterval: 3 * LIVE });

/** Everyone in the clinic today. The server shows a doctor only their own patients. */
export const useQueue = (enabled = true) =>
  useQuery({ queryKey: ['queue', 'today'], queryFn: get<QueueDay>('/queue'), refetchInterval: LIVE, enabled });

export const usePatients = () => useQuery({ queryKey: keys.patients, queryFn: get<PatientCard[]>('/patients') });

export const useBrief = (pid: string) =>
  useQuery({ queryKey: keys.area(pid, 'brief'), queryFn: get<BriefState>(`/patients/${pid}/brief`) });

export interface Week {
  timezone: string;
  appointments: Appointment[];
  slots: string[];
  availability: Availability;
}

export const useSchedule = (start: string, days = 7) =>
  useQuery({
    queryKey: [...keys.schedule(start), days],
    queryFn: get<Week>(`/schedule?start=${start}&days=${days}`),
    placeholderData: keepPreviousData,
  });

export const useNotifications = () =>
  useQuery({
    queryKey: keys.notifications,
    queryFn: get<{ items: Notification[]; unread: number }>('/notifications'),
    refetchInterval: 3 * LIVE,
  });

export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: get<SessionInfo[]>('/me/sessions') });

/** What the site says about itself: here, the number to call in an emergency. */
export const useSite = () =>
  useQuery({ queryKey: ['site'], queryFn: get<{ emergency_number: string }>('/site'), staleTime: Infinity });

/** A change on the server: says when it worked, shows the server's own words when it did not, refreshes `stale`. */
export function useAction<TVars = void, TResult = unknown>(
  fn: (vars: TVars) => Promise<TResult>,
  opts: {
    success?: string | ((result: TResult, vars: TVars) => string);
    stale?: QueryKey[];
    onSuccess?: (result: TResult, vars: TVars) => void;
    /** For forms, which show the error beside the field. */
    quietError?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      for (const queryKey of opts.stale ?? []) void qc.invalidateQueries({ queryKey });
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(result, vars) : opts.success);
      opts.onSuccess?.(result, vars);
    },
    onError: (err) => {
      if (!opts.quietError) toast.error(errorMessage(err) || 'That did not work.');
    },
  });
}

/** Pulling a screen down refreshes everything it shows. */
export function useRefresh(...queryKeys: QueryKey[]) {
  const qc = useQueryClient();
  return () => Promise.all(queryKeys.map((queryKey) => qc.refetchQueries({ queryKey, type: 'active' })));
}
