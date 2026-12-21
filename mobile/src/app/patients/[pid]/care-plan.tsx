import { useLocalSearchParams } from 'expo-router';
import { ChartPage } from '@/features/doctor/ChartPage';
import { CarePlan } from '@/features/care/CarePlan';

export default function PatientCarePlan() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return (
    <ChartPage pid={pid} title="Care plan">
      <CarePlan pid={pid} />
    </ChartPage>
  );
}
