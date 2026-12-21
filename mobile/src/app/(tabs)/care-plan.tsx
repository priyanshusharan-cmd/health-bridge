import { CarePlan } from '@/features/care/CarePlan';
import { useUser } from '@/lib/auth';
import { keys, useRefresh } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Screen } from '@/ui';

export default function MyCarePlan() {
  const { id } = useUser();
  const refresh = useRefresh(keys.patient(id));
  return (
    <Screen title="Care plan" sub="What your doctor asked you to do" corner={<Corner />} onRefresh={refresh}>
      <CarePlan pid={id} />
    </Screen>
  );
}
