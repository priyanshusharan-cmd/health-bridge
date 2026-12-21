import { useLocalSearchParams } from 'expo-router';
import { BillPage } from '@/features/documents/BillPage';

export default function Bill() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BillPage id={id} />;
}
