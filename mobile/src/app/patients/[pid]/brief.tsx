import { useLocalSearchParams } from 'expo-router';
import { BriefPage } from '@/features/doctor/BriefPage';
import { ChartPage } from '@/features/doctor/ChartPage';

export default function PatientBrief() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return (
    <ChartPage pid={pid} title="Brief">
      <BriefPage pid={pid} />
    </ChartPage>
  );
}
