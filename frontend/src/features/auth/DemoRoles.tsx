import { useMutation, useQuery } from '@tanstack/react-query';
import { ENDED } from '../../components/idle';
import { FormError } from '../../components/ui';
import { api, generalError } from '../../lib/api';
import type { User } from '../../lib/types';

const DEMO_NOTE: Record<string, string> = {
  admin: 'Staff, prices, reports',
  clinician: 'Briefs, consultations, prescriptions',
  reception: 'Check-in, booking, payments',
  nurse: 'Measurements before the doctor',
  lab: 'Samples and results',
  patient: 'Their own visits, records and bills',
};

/** Opens the shared demo clinic in one of its roles. There is no password to type or to publish. */
export function DemoRoles({ onOpen }: { onOpen: (user: User) => void }) {
  const roles = useQuery({
    queryKey: ['demo-roles'],
    queryFn: () => api.get<{ role: string; label: string; name: string }[]>('/demo/roles'),
    staleTime: Infinity,
  });
  const open = useMutation({
    mutationFn: (role: string) => api.post<User>('/demo/session', { role }),
    onSuccess: (user) => {
      sessionStorage.removeItem(ENDED);
      onOpen(user);
    },
  });
  if (!roles.data?.length) return null;
  return (
    <section className="stack demo-section" aria-labelledby="demo-title">
      <h3 id="demo-title" className="label">
        Or open the demo clinic as
      </h3>
      <FormError error={generalError(open.error)} />
      <ul className="list demo-roles">
        {roles.data.map(({ role, label }) => (
          <li key={role}>
            <button type="button" disabled={open.isPending} onClick={() => open.mutate(role)}>
              <span className="strong">{label}</span>
              <span className="small muted">{DEMO_NOTE[role]}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="xs muted">Demo accounts are shared and hold sample patients only. The demo resets daily.</p>
    </section>
  );
}
