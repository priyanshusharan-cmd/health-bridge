import { useLocalSearchParams } from 'expo-router';
import { ChartPage } from '@/features/doctor/ChartPage';
import { PatientMessages } from '@/features/doctor/PatientMessages';

export default function PatientConversations() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return (
    <ChartPage pid={pid} title="Messages">
      <PatientMessages pid={pid} />
    </ChartPage>
  );
}
