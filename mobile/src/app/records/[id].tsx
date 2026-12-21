import { useLocalSearchParams } from 'expo-router';
import { RecordPage } from '@/features/records/RecordPage';

export default function MyRecord() {
  const { id, q } = useLocalSearchParams<{ id: string; q?: string }>();
  return <RecordPage id={id} quote={q} />;
}
