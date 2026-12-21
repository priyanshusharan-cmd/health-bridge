import { PastVisit } from '@/features/visits/PastVisit';
import { useEncounters } from '@/lib/queries';
import { ErrorState, List, Loading, Text } from '@/ui';

export function PatientVisits({ pid }: { pid: string }) {
  const { data, isPending, error, refetch } = useEncounters(pid);
  return (
    <>
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data && !data.length ? <Text tone="mute">No visits at this clinic yet.</Text> : null}
      <List items={data ?? []} keyOf={(v) => v.id}>
        {(v) => <PastVisit visit={v} />}
      </List>
    </>
  );
}
