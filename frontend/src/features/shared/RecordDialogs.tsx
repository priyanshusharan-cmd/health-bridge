import { useState } from 'react';
import { Button, Dialog, Field, Input, Select, Textarea } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { keys, useAction } from '../../lib/queries';
import type { RecordDetail } from '../../lib/types';

const KINDS = [
  'Visit note',
  'Lab report',
  'Imaging',
  'Prescription',
  'Discharge summary',
  'Referral',
  'Vaccination',
  'Other',
];

export function EditDetails({
  record,
  pid,
  open,
  onOpenChange,
}: {
  record: RecordDetail;
  pid: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const user = useUser();
  const [form, setForm] = useState({
    title: record.title,
    kind: record.kind,
    date: record.date ?? '',
    provider: record.provider ?? '',
    reason: '',
  });
  const save = useAction(
    () => api.patch(`/records/${record.id}`, { ...form, date: form.date || null, provider: form.provider || null }),
    {
      success: 'Record details updated',
      invalidate: [keys.record(record.id), keys.area(pid, 'records'), keys.area(pid, 'brief')],
      onSuccess: () => onOpenChange(false),
      quietError: true,
    },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Correct details"
      description="The original file never changes. Each correction is kept as a version."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error && !Object.keys((save.error as ApiError).fields ?? {}).length ? (
          <div className="form-error">{errorMessage(save.error)}</div>
        ) : null}
        <Field label="Title" error={fieldError(save.error, 'title')}>
          <Input value={form.title} onChange={set('title')} />
        </Field>
        <div className="form-row">
          <Field label="Type" error={fieldError(save.error, 'kind')}>
            <Select value={form.kind} onChange={set('kind')}>
              {KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </Select>
          </Field>
          <Field label="Date on the record" error={fieldError(save.error, 'date')}>
            <Input type="date" value={form.date} onChange={set('date')} />
          </Field>
        </div>
        <Field label="Provider" error={fieldError(save.error, 'provider')}>
          <Input value={form.provider} onChange={set('provider')} placeholder="Hospital, clinic or lab" />
        </Field>
        <Field
          label={user.role === 'clinician' ? 'Reason for the change' : 'Note (optional)'}
          error={fieldError(save.error, 'reason')}
        >
          <Input value={form.reason} onChange={set('reason')} placeholder="Date taken from the letterhead" />
        </Field>
      </div>
    </Dialog>
  );
}

export function CorrectText({
  record,
  open,
  onOpenChange,
}: {
  record: RecordDetail;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [text, setText] = useState(record.text);
  const [reason, setReason] = useState('');
  const save = useAction(
    () => api.post(`/records/${record.id}/text`, { text, reason, expected_version: record.version }),
    {
      success: 'Text corrected. The brief will need to be prepared again.',
      invalidate: [keys.record(record.id), keys.area(record.patient_id, 'brief')],
      onSuccess: () => onOpenChange(false),
      quietError: true,
    },
  );
  return (
    <Dialog
      wide
      open={open}
      onOpenChange={onOpenChange}
      title="Correct extracted text"
      description="Fix what the scanner misread. The original file is kept as it was."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => save.mutate()}
          >
            Save correction
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error ? <div className="form-error">{errorMessage(save.error)}</div> : null}
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ minHeight: 320, fontVariantNumeric: 'tabular-nums' }}
          aria-label="Record text"
        />
        <Field label="What did you correct?">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Haemoglobin value misread as 1.8"
          />
        </Field>
      </div>
    </Dialog>
  );
}

export function RemoveRecord({
  record,
  pid,
  open,
  onOpenChange,
  onDone,
}: {
  record: RecordDetail;
  pid: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const remove = useAction(() => api.post(`/records/${record.id}/remove`, { reason }), {
    success: 'Record removed',
    invalidate: [keys.area(pid, 'records'), keys.area(pid, 'brief'), keys.area(pid, 'overview')],
    onSuccess: () => {
      onOpenChange(false);
      onDone();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Remove this record?"
      description="It disappears from the record list and future briefs. The removal is noted in the activity log."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Keep it</Button>
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        </>
      }
    >
      <Field label="Reason (optional)">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Uploaded the wrong file" />
      </Field>
    </Dialog>
  );
}
