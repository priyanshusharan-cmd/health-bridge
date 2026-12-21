import { HealthPage } from '@/features/health/HealthPage';
import { useUser } from '@/lib/auth';
import { keys, useRefresh } from '@/lib/queries';
import { Screen } from '@/ui';

export default function MyHealth() {
  const { id } = useUser();
  const refresh = useRefresh(keys.patient(id));
  return (
    <Screen
      back
      title="Health"
      sub="What you take, what you react to, and what you measure at home."
      onRefresh={refresh}
    >
      <HealthPage pid={id} />
    </Screen>
  );
}
