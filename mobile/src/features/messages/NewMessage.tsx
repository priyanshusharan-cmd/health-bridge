import { useState } from 'react';
import { api, fieldError, generalError } from '@/lib/api';
import { keys, useAction, useSite } from '@/lib/queries';
import { go } from '@/navigation/go';
import { Button, FormError, Input, Sheet } from '@/ui';

export function NewMessage({ pid, onClose }: { pid: string; onClose: () => void }) {
  const emergency = useSite().data?.emergency_number ?? 'your local emergency number';
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const start = useAction(() => api.post<{ id: string }>(`/patients/${pid}/conversations`, { subject, text }), {
    stale: [['inbox'], keys.area(pid, 'conversations')],
    onSuccess: (made) => {
      onClose();
      go(`/messages/${made.id}`);
    },
    quietError: true,
  });
  return (
    <Sheet
      title="New message"
      description={`Messages are read during clinic hours. In an emergency, call ${emergency}.`}
      onClose={onClose}
      footer={<Button kind="main" title="Send" busy={start.isPending} onPress={() => start.mutate()} />}
    >
      <FormError message={generalError(start.error)} />
      <Input
        label="Subject"
        value={subject}
        onChangeText={setSubject}
        error={fieldError(start.error, 'subject')}
        placeholder="Question about my tablets"
      />
      <Input label="Message" value={text} onChangeText={setText} error={fieldError(start.error, 'text')} lines={6} />
    </Sheet>
  );
}
