import { useState } from 'react';
import { Button, Dialog, Field, Input, Select, Skeleton, Tag } from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { keys, useAction, useAllergies } from '../../lib/queries';
import type { Allergy } from '../../lib/types';

export function Allergies({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending } = useAllergies(pid);
  const [adding, setAdding] = useState(false);
  const verify = useAction((id: string) => api.post(`/allergies/${id}/verify`), {
    success: 'Allergy confirmed',
    invalidate: [keys.area(pid, 'allergies')],
  });
  const remove = useAction((a: Allergy) => api.del(`/allergies/${a.id}`), {
    success: (_, a) => `${a.substance} removed`,
    invalidate: [keys.area(pid, 'allergies'), keys.area(pid, 'brief')],
  });
  return (
    <section className="section">
      <div className="section-head">
        <h2>Allergies</h2>
        <Button size="sm" onClick={() => setAdding(true)}>
          Add allergy
        </Button>
      </div>
      {isPending ? <Skeleton lines={2} /> : null}
      {data && !data.length ? (
        <p className="muted">
          No allergies listed. If you have none that you know of, tell your clinician at the visit so they can record
          it.
        </p>
      ) : null}
      <ul className="list">
        {(data ?? []).map((a) => (
          <li key={a.id} className="spread" style={{ padding: '12px 0', alignItems: 'flex-start' }}>
            <div>
              <div className="strong">
                {a.substance}{' '}
                {a.severity !== 'unknown' ? (
                  <Tag tone={a.severity === 'severe' ? 'clash' : undefined}>{a.severity}</Tag>
                ) : null}
              </div>
              <div className="small muted">{a.reaction || 'Reaction not described'}</div>
              <div style={{ marginTop: 6 }}>
                {a.source === 'clinician_verified' ? (
                  <Tag tone="ink">Confirmed{a.verified_by ? ` by ${a.verified_by.name}` : ''}</Tag>
                ) : (
                  <Tag>Patient reported</Tag>
                )}
              </div>
            </div>
            <div className="cluster">
              {user.role === 'clinician' && a.source !== 'clinician_verified' ? (
                <Button size="sm" variant="primary" onClick={() => verify.mutate(a.id)}>
                  Confirm
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => remove.mutate(a)}>
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {adding ? <AllergyDialog pid={pid} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}

function AllergyDialog({ pid, onClose }: { pid: string; onClose: () => void }) {
  const [form, setForm] = useState({ substance: '', reaction: '', severity: 'unknown' });
  const save = useAction(() => api.post(`/patients/${pid}/allergies`, form), {
    success: 'Allergy added',
    invalidate: [keys.area(pid, 'allergies'), keys.area(pid, 'brief'), keys.area(pid, 'overview')],
    onSuccess: onClose,
    quietError: true,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add allergy"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error && !fieldError(save.error, 'substance') ? (
          <div className="form-error">{errorMessage(save.error)}</div>
        ) : null}
        <Field label="Medicine, food or substance" error={fieldError(save.error, 'substance')}>
          <Input
            value={form.substance}
            onChange={(e) => setForm((f) => ({ ...f, substance: e.target.value }))}
            placeholder="Penicillin"
            autoFocus
          />
        </Field>
        <Field label="What happened" error={fieldError(save.error, 'reaction')}>
          <Input
            value={form.reaction}
            onChange={(e) => setForm((f) => ({ ...f, reaction: e.target.value }))}
            placeholder="Itchy rash after two days"
          />
        </Field>
        <Field label="How bad was it">
          <Select value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}>
            <option value="unknown">Not sure</option>
            <option value="mild">Mild</option>
            <option value="moderate">Moderate</option>
            <option value="severe">Severe (swelling, trouble breathing)</option>
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}
