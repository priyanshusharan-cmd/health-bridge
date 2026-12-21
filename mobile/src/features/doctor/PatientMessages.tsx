import { useState } from 'react';
import { ConversationRow } from '@/features/messages/ConversationRow';
import { NewMessage } from '@/features/messages/NewMessage';
import { usePatientConversations } from '@/lib/queries';
import { Button, ErrorState, List, Loading, Text } from '@/ui';

export function PatientMessages({ pid }: { pid: string }) {
  const { data, isPending, error, refetch } = usePatientConversations(pid);
  const [writing, setWriting] = useState(false);
  return (
    <>
      <Button
        kind="main"
        title="Message patient"
        onPress={() => setWriting(true)}
        style={{ alignSelf: 'flex-start' }}
      />
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data && !data.length ? <Text tone="mute">No conversations with this patient yet.</Text> : null}
      <List items={data ?? []} keyOf={(c) => c.id}>
        {(c) => <ConversationRow conversation={c} />}
      </List>
      {writing ? <NewMessage pid={pid} onClose={() => setWriting(false)} /> : null}
    </>
  );
}
