import { useState } from 'react';
import { ConversationRow } from '@/features/messages/ConversationRow';
import { NewMessage } from '@/features/messages/NewMessage';
import { useUser } from '@/lib/auth';
import { useInbox, useRefresh } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Button, ErrorState, List, Loading, Screen, Segmented, Text } from '@/ui';

export default function Messages() {
  const user = useUser();
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [writing, setWriting] = useState(false);
  const { data, isPending, error, refetch } = useInbox(status);
  const refresh = useRefresh(['inbox']);
  const waiting = (data ?? []).filter((c) => c.awaiting === user.role).length;
  const patient = user.role === 'patient';
  const none = patient
    ? 'No open conversations. Ask your care team anything before or after a visit.'
    : 'No open conversations with your patients.';

  return (
    <Screen
      title="Messages"
      sub={waiting ? `${waiting} waiting for your reply` : 'You are up to date'}
      corner={<Corner />}
      actions={patient ? <Button kind="main" title="New message" onPress={() => setWriting(true)} /> : undefined}
      onRefresh={refresh}
    >
      <Segmented
        label="Show"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'resolved', label: 'Closed' },
        ]}
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data && !data.length ? <Text tone="mute">{status === 'open' ? none : 'No closed conversations.'}</Text> : null}
      <List items={data ?? []} keyOf={(c) => c.id}>
        {(c) => <ConversationRow conversation={c} />}
      </List>
      {writing ? <NewMessage pid={user.id} onClose={() => setWriting(false)} /> : null}
    </Screen>
  );
}
