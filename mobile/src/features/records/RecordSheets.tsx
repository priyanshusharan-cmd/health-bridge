import { useState } from 'react';
import type { RecordDetail } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useRecords } from '@/lib/queries';
import { leave } from '@/navigation/go';
import { Button, DateField, FormError, Input, Picker, Sheet } from '@/ui';

interface Props {
  record: RecordDetail;
  onClose: () => void;
}

export function CorrectSheet({ record, onClose }: Props) {
  const clinician = useUser().role === 'clinician';
  const kinds = useRecords(record.patient_id).data?.kinds ?? [record.kind];
  const [form, setForm] = useState({
    title: record.title,
    kind: record.kind,
    date: record.date ?? '',
    provider: record.provider ?? '',
    reason: '',
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const save = useAction(
    () => api.patch(`/records/${record.id}`, { ...form, date: form.date || null, provider: form.provider || null }),
    {
      success: 'Record details updated',
      stale: [keys.record(record.id), keys.area(record.patient_id, 'records'), keys.area(record.patient_id, 'brief')],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const wrong = (key: string) => fieldError(save.error, key);
  return (
    <Sheet
      title="Correct details"
      description="The original file never changes. Each correction is kept as a version."
      onClose={onClose}
      footer={<Button kind="main" title="Save" busy={save.isPending} onPress={() => save.mutate()} />}
    >
      <FormError message={generalError(save.error)} />
      <Input label="Title" value={form.title} onChangeText={set('title')} error={wrong('title')} />
      <Picker
        label="Type"
        value={form.kind}
        onChange={set('kind')}
        options={kinds.map((k) => ({ value: k, label: k }))}
        error={wrong('kind')}
      />
      <DateField
        label="Date on the record"
        value={form.date}
        onChange={set('date')}
        latest={new Date()}
        clearable
        error={wrong('date')}
      />
      <Input
        label="Provider"
        value={form.provider}
        onChangeText={set('provider')}
        placeholder="Hospital, clinic or lab"
        error={wrong('provider')}
      />
      <Input
        label={clinician ? 'Reason for the change' : 'Note (optional)'}
        value={form.reason}
        onChangeText={set('reason')}
        placeholder="Date taken from the letterhead"
        error={wrong('reason')}
      />
    </Sheet>
  );
}

export function RemoveSheet({ record, onClose }: Props) {
  const [reason, setReason] = useState('');
  const remove = useAction(() => api.post(`/records/${record.id}/remove`, { reason }), {
    success: 'Record removed',
    stale: [keys.patient(record.patient_id)],
    onSuccess: () => {
      onClose();
      leave();
    },
    quietError: true,
  });
  return (
    <Sheet
      title="Remove this record?"
      description="It leaves the record list and future briefs. The removal is noted in the activity log."
      onClose={onClose}
    >
      <FormError message={generalError(remove.error)} />
      <Input
        label="Reason (optional)"
        value={reason}
        onChangeText={setReason}
        maxLength={300}
        error={fieldError(remove.error, 'reason')}
      />
      <Button kind="danger" title="Remove record" busy={remove.isPending} onPress={() => remove.mutate()} />
      <Button title="Keep it" onPress={onClose} />
    </Sheet>
  );
}
