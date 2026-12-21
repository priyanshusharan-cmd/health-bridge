import { useLocalSearchParams } from 'expo-router';
import { PatientChart } from '@/features/doctor/PatientChart';

export default function Patient() {
  const { pid } = useLocalSearchParams<{ pid: string }>();
  return <PatientChart pid={pid} />;
}
