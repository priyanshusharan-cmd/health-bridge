/** Names of cached answers. Both apps use the same ones, so a live update refreshes the same things. */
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
