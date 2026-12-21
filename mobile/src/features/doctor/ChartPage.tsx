import type { ReactNode } from 'react';
import { keys, useOverview, useRefresh } from '@/lib/queries';
import { Screen } from '@/ui';

/** A page of one patient's chart. The name stays in sight, so nobody reads the wrong person's record. */
export function ChartPage({ pid, title, children }: { pid: string; title: string; children: ReactNode }) {
  const patient = useOverview(pid).data?.patient;
  const refresh = useRefresh(keys.patient(pid));
  return (
    <Screen back title={title} sub={patient?.name} onRefresh={refresh}>
      {children}
    </Screen>
  );
}
