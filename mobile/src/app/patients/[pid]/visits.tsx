import { useLocalSearchParams } from 'expo-router';
import { ChartPage } from '@/features/doctor/ChartPage';
import { PatientVisits } from '@/features/doctor/PatientVisits';

export default function PatientEncounters() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return (
    <ChartPage pid={pid} title="Visits">
      <PatientVisits pid={pid} />
    </ChartPage>
  );
}
