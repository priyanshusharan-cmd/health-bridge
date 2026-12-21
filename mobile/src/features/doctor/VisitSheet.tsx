import { useState } from 'react';
import { when } from '@web/lib/format';
import type { Appointment } from '@web/lib/types';
import { api } from '@/lib/api';
import { keys, useAction } from '@/lib/queries';
import { useNow } from '@/lib/useNow';
import { go } from '@/navigation/go';
import { Button, Input, LinkText, Sheet, Stack, Text } from '@/ui';

/** A booked visit: cancel it beforehand, or say afterwards whether the patient came. */
export function VisitSheet({ visit, onClose }: { visit: Appointment; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const started = Date.parse(visit.starts_at) <= useNow();
  const stale = [['schedule'], keys.today];
  const cancel = useAction(() => api.post(`/appointments/${visit.id}/cancel`, { reason }), {
    success: 'Visit cancelled. The patient has been told.',
    stale,
    onSuccess: onClose,
  });
  const outcome = useAction(
    (status: 'completed' | 'no_show') => api.post(`/appointments/${visit.id}/outcome`, { status }),
    { success: 'Visit updated', stale, onSuccess: onClose },
  );
  const saying = outcome.isPending ? outcome.variables : undefined;
  return (
    <Sheet
      title={visit.patient?.name ?? 'Visit'}
      description={`${when(visit.starts_at)} · ${visit.mode === 'video' ? 'Video call' : visit.location}`}
      onClose={onClose}
    >
      {visit.reason ? <Text>{visit.reason}</Text> : null}
      <LinkText
        title="Open the chart"
        onPress={() => {
          onClose();
          go(`/patients/${visit.patient_id}`);
        }}
      />
      {visit.status !== 'booked' ? (
        <Text tone="mute">{visit.status === 'completed' ? 'Seen' : 'Did not attend'}</Text>
      ) : started ? (
        <Stack>
          <Button
            kind="main"
            title="Mark as seen"
            busy={saying === 'completed'}
            disabled={outcome.isPending}
            onPress={() => outcome.mutate('completed')}
          />
          <Button
            title="Did not attend"
            busy={saying === 'no_show'}
            disabled={outcome.isPending}
            onPress={() => outcome.mutate('no_show')}
          />
        </Stack>
      ) : (
        <Stack gap="lg">
          <Input
            label="Reason for cancelling (sent to the patient)"
            value={reason}
            onChangeText={setReason}
            maxLength={300}
          />
          <Button kind="danger" title="Cancel visit" busy={cancel.isPending} onPress={() => cancel.mutate()} />
        </Stack>
      )}
    </Sheet>
  );
}
