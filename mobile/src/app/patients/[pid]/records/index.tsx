import { useLocalSearchParams } from 'expo-router';
import { ChartPage } from '@/features/doctor/ChartPage';
import { RecordsPage } from '@/features/records/RecordsPage';

export default function PatientRecords() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return (
    <ChartPage pid={pid} title="Records">
      <RecordsPage pid={pid} />
    </ChartPage>
  );
}
