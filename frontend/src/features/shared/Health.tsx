import { useMemo, useState } from 'react';
import { LineChart, type Series } from '../../components/score';
import {
  Button,
  Check,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  Segmented,
  Select,
  Skeleton,
  Tag,
  Textarea,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { TIMING, ago, day, dose, localInput } from '../../lib/format';
import { keys, useAction, useAllergies, useMedications, useVitals } from '../../lib/queries';
import type { Allergy, Medication, Vital, VitalType } from '../../lib/types';

export function HealthPage({ pid }: { pid: string }) {
  return (
    <div className="stack-lg">
      <Medications pid={pid} />
      <Allergies pid={pid} />
      <Readings pid={pid} />
    </div>
  );
}

/* ---------- Medications ---------- */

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

function Medications({ pid }: { pid: string }) {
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
            : 'Nothing listed yet. Add what the patient takes, or ask them to.'}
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

/* ---------- Allergies ---------- */

function Allergies({ pid }: { pid: string }) {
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

/* ---------- Readings ---------- */

const KINDS: { type: VitalType; label: string; unit: string }[] = [
  { type: 'blood_pressure', label: 'Blood pressure', unit: 'mmHg' },
  { type: 'heart_rate', label: 'Heart rate', unit: 'bpm' },
  { type: 'weight', label: 'Weight', unit: 'kg' },
  { type: 'glucose', label: 'Blood sugar', unit: 'mg/dL' },
  { type: 'temperature', label: 'Temperature', unit: '°C' },
  { type: 'spo2', label: 'Oxygen', unit: '%' },
];

export function readingText(v: Vital): string {
  return v.type === 'blood_pressure' ? `${v.systolic}/${v.diastolic}` : `${v.value}`;
}

export function kindLabel(t: VitalType): string {
  return KINDS.find((k) => k.type === t)?.label ?? t;
}

function Readings({ pid }: { pid: string }) {
  const user = useUser();
  const [days, setDays] = useState<'30' | '90' | '365'>('90');
  const { data, isPending } = useVitals(pid, Number(days));
  const [logging, setLogging] = useState(false);
  const byType = useMemo(() => {
    const m = new Map<VitalType, Vital[]>();
    for (const v of data?.readings ?? []) m.set(v.type, [...(m.get(v.type) ?? []), v]);
    return m;
  }, [data]);
  const [active, setActive] = useState<VitalType | null>(null);
  const shown = active && byType.has(active) ? active : (KINDS.find((k) => byType.has(k.type))?.type ?? null);
  const readings = shown ? byType.get(shown)! : [];
  const series: Series[] =
    shown === 'blood_pressure'
      ? [
          { key: 'sys', label: 'Systolic', points: readings.map((r) => ({ t: r.measured_at, v: r.systolic! })) },
          {
            key: 'dia',
            label: 'Diastolic',
            points: readings.map((r) => ({ t: r.measured_at, v: r.diastolic! })),
            dashed: true,
          },
        ]
      : shown
        ? [{ key: shown, label: kindLabel(shown), points: readings.map((r) => ({ t: r.measured_at, v: r.value! })) }]
        : [];
  const remove = useAction((id: string) => api.del(`/vitals/${id}`), {
    success: 'Reading deleted',
    invalidate: [keys.area(pid, 'vitals')],
  });

  return (
    <section className="section">
      <div className="section-head">
        <h2>Readings</h2>
        <div className="cluster">
          <Segmented
            label="Period"
            value={days}
            onChange={setDays}
            options={[
              { value: '30', label: '30 d' },
              { value: '90', label: '90 d' },
              { value: '365', label: '1 yr' },
            ]}
          />
          <Button size="sm" onClick={() => setLogging(true)}>
            Log a reading
          </Button>
        </div>
      </div>
      {isPending ? <Skeleton lines={4} /> : null}
      {data && !data.readings.length ? (
        <Empty title="No readings in this period">
          {user.role === 'patient'
            ? 'Log blood pressure, sugar, weight or other readings you take at home. Your clinician sees the trend before your visit.'
            : 'The patient has not logged any readings in this period.'}
        </Empty>
      ) : null}
      {shown ? (
        <div className="stack">
          <div className="tabs" role="tablist" aria-label="Reading type">
            {KINDS.filter((k) => byType.has(k.type)).map((k) => (
              <button
                key={k.type}
                role="tab"
                type="button"
                aria-selected={k.type === shown}
                onClick={() => setActive(k.type)}
              >
                {k.label}
              </button>
            ))}
          </div>
          <LineChart series={series} unit={KINDS.find((k) => k.type === shown)!.unit} days={Number(days)} />
          <details>
            <summary className="small muted" style={{ cursor: 'pointer' }}>
              All {readings.length} {kindLabel(shown).toLowerCase()} readings
            </summary>
            <table className="table" style={{ marginTop: 8 }}>
              <tbody>
                {readings.slice(0, 60).map((r) => (
                  <tr key={r.id}>
                    <td className="num strong">
                      {readingText(r)} <span className="muted">{r.unit}</span>
                    </td>
                    <td className="small muted">{r.context.replace('_', ' ')}</td>
                    <td className="small muted">
                      {day(r.measured_at)} · {ago(r.measured_at)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {r.recorded_by.id === user.id ? (
                        <Button size="sm" variant="ghost" onClick={() => remove.mutate(r.id)}>
                          Delete
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      ) : null}
      {logging ? <VitalDialog pid={pid} initial={shown ?? 'blood_pressure'} onClose={() => setLogging(false)} /> : null}
    </section>
  );
}

function VitalDialog({ pid, initial, onClose }: { pid: string; initial: VitalType; onClose: () => void }) {
  const [type, setType] = useState<VitalType>(initial);
  const [value, setValue] = useState('');
  const [sys, setSys] = useState('');
  const [dia, setDia] = useState('');
  const [context, setContext] = useState('');
  const [at, setAt] = useState(localInput(new Date()));
  const [note, setNote] = useState('');
  const unit = KINDS.find((k) => k.type === type)!.unit;
  const save = useAction(
    () =>
      api.post(`/patients/${pid}/vitals`, {
        type,
        value: type === 'blood_pressure' ? null : Number(value),
        systolic: type === 'blood_pressure' ? Number(sys) : null,
        diastolic: type === 'blood_pressure' ? Number(dia) : null,
        context,
        note,
        measured_at: new Date(at).toISOString(),
      }),
    {
      success: 'Reading saved',
      invalidate: [keys.area(pid, 'vitals'), keys.area(pid, 'overview')],
      onSuccess: onClose,
      quietError: true,
    },
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Log a reading"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save reading
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error ? <div className="form-error">{errorMessage(save.error)}</div> : null}
        <Field label="What did you measure">
          <Select value={type} onChange={(e) => setType(e.target.value as VitalType)}>
            {KINDS.map((k) => (
              <option key={k.type} value={k.type}>
                {k.label} ({k.unit})
              </option>
            ))}
          </Select>
        </Field>
        {type === 'blood_pressure' ? (
          <div className="form-row">
            <Field label="Top number (systolic)">
              <Input
                inputMode="numeric"
                value={sys}
                onChange={(e) => setSys(e.target.value.replace(/\D/g, ''))}
                placeholder="120"
              />
            </Field>
            <Field label="Bottom number (diastolic)">
              <Input
                inputMode="numeric"
                value={dia}
                onChange={(e) => setDia(e.target.value.replace(/\D/g, ''))}
                placeholder="80"
              />
            </Field>
          </div>
        ) : (
          <Field label={`Value (${unit})`}>
            <Input
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </Field>
        )}
        <div className="form-row">
          <Field label="When">
            <Input
              type="datetime-local"
              value={at}
              max={localInput(new Date())}
              onChange={(e) => setAt(e.target.value)}
            />
          </Field>
          <Field label="Context">
            <Select value={context} onChange={(e) => setContext(e.target.value)}>
              <option value="">Not noted</option>
              {type === 'glucose' ? (
                <>
                  <option value="fasting">Fasting</option>
                  <option value="after_meal">After a meal</option>
                  <option value="random">Random</option>
                </>
              ) : (
                <>
                  <option value="resting">At rest</option>
                  <option value="after_activity">After activity</option>
                </>
              )}
            </Select>
          </Field>
        </div>
        <Field label="Note (optional)">
          <Textarea rows={2} style={{ minHeight: 60 }} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
