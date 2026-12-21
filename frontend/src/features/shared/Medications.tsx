import { useState } from 'react';
import { Button, Check, Dialog, Empty, ErrorState, Field, Input, Select, Skeleton, Tag } from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { TIMING, dose } from '../../lib/format';
import { keys, useAction, useMedications } from '../../lib/queries';
import type { Medication } from '../../lib/types';

export function DoseStrip({ schedule, asNeeded }: { schedule: [number, number, number]; asNeeded: boolean }) {
  const slots = ['Morning', 'Noon', 'Night'];
  return (
    <span
      className="cluster"
      style={{ gap: 12, flexWrap: 'nowrap' }}
      role="img"
      aria-label={
        asNeeded && !schedule.some(Boolean)
          ? 'Take when needed'
          : `${slots.map((s, i) => `${s} ${schedule[i]}`).join(', ')}`
      }
    >
      <span className="dose-strip" aria-hidden="true">
        {schedule.map((n, i) => (
          <i key={i} className={n ? 'fill-done' : asNeeded ? 'fill-wait' : 'fill-none'} />
        ))}
        {slots.map((s) => (
          <span key={s}>{s === 'Morning' ? 'MORN' : s.toUpperCase()}</span>
        ))}
      </span>
      <span className="dose-count" aria-hidden="true">
        {asNeeded && !schedule.some(Boolean) ? 'SOS' : dose(schedule)}
      </span>
    </span>
  );
}

export function Medications({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending, error, refetch } = useMedications(pid);
  const [editing, setEditing] = useState<Medication | 'new' | null>(null);
  const verify = useAction((id: string) => api.post(`/medications/${id}/verify`), {
    success: 'Medication confirmed',
    invalidate: [keys.area(pid, 'medications')],
  });
  const stop = useAction(
    (m: Medication) => api.patch(`/medications/${m.id}`, { status: m.status === 'active' ? 'stopped' : 'active' }),
    {
      success: (_, m) => (m.status === 'active' ? `${m.name} marked as stopped` : `${m.name} restarted`),
      invalidate: [keys.area(pid, 'medications'), keys.area(pid, 'brief')],
    },
  );
  const active = (data ?? []).filter((m) => m.status === 'active');
  const stopped = (data ?? []).filter((m) => m.status === 'stopped');
  return (
    <section className="section" style={{ paddingTop: 0 }}>
      <div className="section-head">
        <h2>Medications</h2>
        <Button size="sm" onClick={() => setEditing('new')}>
          Add medication
        </Button>
      </div>
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={3} height={30} /> : null}
      {data && !data.length ? (
        <Empty title="No medications listed">
          {user.role === 'patient'
            ? 'List every tablet, syrup or supplement you take, including ones you bought yourself. Your clinician confirms them at the visit.'
            : 'No medicines listed yet. Add them here or ask the patient to.'}
        </Empty>
      ) : null}
      <ul className="list">
        {active.map((m) => (
          <li key={m.id} className="med">
            <div style={{ minWidth: 0 }}>
              <div className="strong">
                {m.name}{' '}
                {m.dose ? (
                  <span className="muted" style={{ fontWeight: 400 }}>
                    {m.dose}
                  </span>
                ) : null}
              </div>
              <div className="small muted">
                {[TIMING[m.timing], m.notes].filter(Boolean).join(' · ') || 'No timing noted'}
              </div>
              <div style={{ marginTop: 6 }}>
                {m.source === 'clinician_verified' ? (
                  <Tag tone="ink">Confirmed{m.verified_by ? ` by ${m.verified_by.name}` : ''}</Tag>
                ) : (
                  <Tag>Patient reported</Tag>
                )}
              </div>
            </div>
            <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
            <div className="cluster" style={{ justifyContent: 'flex-end' }}>
              {user.role === 'clinician' && m.source !== 'clinician_verified' ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => verify.mutate(m.id)}
                  busy={verify.isPending && verify.variables === m.id}
                >
                  Confirm
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => setEditing(m)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => stop.mutate(m)}>
                Stopped
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {stopped.length ? (
        <details style={{ marginTop: 12 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>
            {stopped.length} stopped
          </summary>
          <ul className="list">
            {stopped.map((m) => (
              <li key={m.id} className="spread small" style={{ padding: '8px 0' }}>
                <span className="muted" style={{ textDecoration: 'line-through' }}>
                  {m.name} {m.dose}
                </span>
                <Button size="sm" variant="ghost" onClick={() => stop.mutate(m)}>
                  Restart
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {editing ? (
        <MedicationDialog pid={pid} med={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </section>
  );
}

function MedicationDialog({ pid, med, onClose }: { pid: string; med: Medication | null; onClose: () => void }) {
  const [form, setForm] = useState({
    name: med?.name ?? '',
    dose: med?.dose ?? '',
    schedule: (med?.schedule ?? [1, 0, 0]) as [number, number, number],
    timing: med?.timing ?? 'after_food',
    as_needed: med?.as_needed ?? false,
    notes: med?.notes ?? '',
  });
  const save = useAction(
    () =>
      med
        ? api.patch(`/medications/${med.id}`, {
            dose: form.dose,
            schedule: form.schedule,
            timing: form.timing,
            as_needed: form.as_needed,
            notes: form.notes,
          })
        : api.post(`/patients/${pid}/medications`, form),
    {
      success: med ? 'Medication updated' : 'Medication added',
      invalidate: [keys.area(pid, 'medications'), keys.area(pid, 'brief'), keys.area(pid, 'overview')],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const remove = useAction(() => api.del(`/medications/${med!.id}`), {
    success: 'Medication removed',
    invalidate: [keys.area(pid, 'medications'), keys.area(pid, 'brief')],
    onSuccess: onClose,
  });
  const setSlot = (i: number, v: number) =>
    setForm((f) => ({ ...f, schedule: f.schedule.map((x, j) => (j === i ? v : x)) as [number, number, number] }));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={med ? `Edit ${med.name}` : 'Add medication'}
      description="Use the chemist's notation: how many to take in the morning, at noon and at night."
      footer={
        <>
          {med ? (
            <Button
              variant="danger"
              style={{ marginRight: 'auto' }}
              onClick={() => remove.mutate()}
              busy={remove.isPending}
            >
              Remove
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error && !err('name') && !err('schedule') ? (
          <div className="form-error">{errorMessage(save.error)}</div>
        ) : null}
        <div className="form-row">
          <Field label="Medicine" error={err('name')}>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              disabled={!!med}
              placeholder="Metformin"
              autoFocus={!med}
            />
          </Field>
          <Field label="Strength or dose" error={err('dose')}>
            <Input
              value={form.dose}
              onChange={(e) => setForm((f) => ({ ...f, dose: e.target.value }))}
              placeholder="500 mg"
            />
          </Field>
        </div>
        <div className="field">
          <span className="label">When it is taken</span>
          <div className="cluster" style={{ gap: 16 }}>
            {['Morning', 'Noon', 'Night'].map((slot, i) => (
              <label key={slot} className="stack" style={{ gap: 4 }}>
                <span className="xs muted">{slot}</span>
                <Select
                  value={form.schedule[i]}
                  onChange={(e) => setSlot(i, Number(e.target.value))}
                  style={{ width: 80 }}
                  aria-label={`${slot} count`}
                >
                  {[0, 1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
            <DoseStrip schedule={form.schedule} asNeeded={form.as_needed} />
          </div>
          {err('schedule') || err('request') ? (
            <span className="field-error">{err('schedule') ?? err('request')}</span>
          ) : null}
        </div>
        <div className="form-row">
          <Field label="With food">
            <Select
              value={form.timing}
              onChange={(e) => setForm((f) => ({ ...f, timing: e.target.value as Medication['timing'] }))}
            >
              <option value="before_food">Before food</option>
              <option value="after_food">After food</option>
              <option value="with_food">With food</option>
              <option value="any">Any time</option>
            </Select>
          </Field>
          <div className="field" style={{ alignContent: 'end', paddingBottom: 8 }}>
            <Check
              label="Also taken when needed (SOS)"
              checked={form.as_needed}
              onChange={(e) => setForm((f) => ({ ...f, as_needed: e.target.checked }))}
            />
          </div>
        </div>
        <Field label="Notes" error={err('notes')}>
          <Input
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            placeholder="Once a week, on Sundays"
          />
        </Field>
      </div>
    </Dialog>
  );
}
