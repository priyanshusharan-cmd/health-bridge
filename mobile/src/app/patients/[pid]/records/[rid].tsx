import { useLocalSearchParams } from 'expo-router';
import { RecordPage } from '@/features/records/RecordPage';

export default function PatientRecord() {
  const { rid, q } = useLocalSearchParams<{ rid: string; q?: string }>();
  return <RecordPage id={rid} quote={q} />;
}
