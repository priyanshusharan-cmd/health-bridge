import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Who runs this installation and what the policies depend on. Comes from the server's settings. */
export interface Site {
  operator: string;
  contact: {
    email: string;
    phone: string;
    address: string;
    hours: string;
    grievance_officer: string;
    form: boolean;
  };
  topics: { value: string; label: string }[];
  emergency_number: string;
  policies_updated: string;
  uses_ai_model: boolean;
  session_hours: number;
}

export function useSite() {
  return useQuery({
    queryKey: ['site'],
    queryFn: ({ signal }) => api.get<Site>('/site', signal),
    staleTime: Infinity,
  });
}
