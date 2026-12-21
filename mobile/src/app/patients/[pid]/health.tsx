import { useLocalSearchParams } from 'expo-router';
import { ChartPage } from '@/features/doctor/ChartPage';
import { HealthPage } from '@/features/health/HealthPage';

export default function PatientHealth() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return (
    <ChartPage pid={pid} title="Health">
      <HealthPage pid={pid} />
    </ChartPage>
  );
}
