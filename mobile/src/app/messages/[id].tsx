import { useLocalSearchParams } from 'expo-router';
import { ThreadPage } from '@/features/messages/ThreadPage';

export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ThreadPage id={id} />;
}
