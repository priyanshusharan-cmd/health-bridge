import { useMemo, useState } from 'react';
import { LineChart, type Series } from '../../components/score';
import { Button, Dialog, Empty, Field, Input, Segmented, Select, Skeleton, Textarea } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day, localInput } from '../../lib/format';
import { keys, useAction, useVitals } from '../../lib/queries';
import type { Vital, VitalType } from '../../lib/types';
import { KINDS, readingText, kindLabel } from './vitals';

export function Readings({ pid }: { pid: string }) {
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
