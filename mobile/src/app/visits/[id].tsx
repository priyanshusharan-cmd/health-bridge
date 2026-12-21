import { useLocalSearchParams } from 'expo-router';
import { VisitPage } from '@/features/documents/VisitPage';

export default function Visit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <VisitPage id={id} />;
}
