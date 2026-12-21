import { Plus, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  Button,
  Check,
  Dialog,
  ErrorState,
  Field,
  FormError,
  Input,
  Notice,
  Select,
  Skeleton,
  Tag,
  Textarea,
} from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { TIMING, day, person, rupees, time } from '../../lib/format';
import {
  keys,
  useAction,
  useAllergies,
  useBrief,
  useEncounter,
  useEncounters,
  useMedications,
  useServices,
} from '../../lib/queries';
import type { AllergyMatch, Encounter, RxItem, VisitNote } from '../../lib/types';
import { VisitPaper } from '../shared/Documents';
import { DoseStrip, kindLabel, readingText } from '../shared/Health';

export function ConsultRoom() {
  const { eid = '' } = useParams();
  const { data, isPending, error, refetch } = useEncounter(eid);
  const navigate = useNavigate();
  const start = useAction(() => api.post(`/encounters/${eid}/start`), { invalidate: [['encounter', eid], ['queue']] });
  const [adding, setAdding] = useState(false);
  if (isPending) return <Skeleton lines={10} height={22} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (data.status === 'in_consult') return <OpenVisit key={data.id} visit={data} />;
  if (data.status === 'completed') {
    return (
      <div className="paper-page">
        <div className="spread no-print" style={{ marginBottom: 20 }}>
          <Link to={`/patients/${data.patient_id}/visits`}>← {data.patient.name}</Link>
          <span className="cluster">
            <Button size="sm" onClick={() => setAdding(true)}>
              Add to note
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          </span>
        </div>
        <VisitPaper visit={data} />
        <div className="cluster no-print" style={{ marginTop: 20 }}>
          <OrderTests visit={data} />
          <Link to="/" className="btn">
            Back to today
          </Link>
        </div>
        {adding ? <Addendum id={eid} onClose={() => setAdding(false)} /> : null}
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <VisitHead visit={data} />
      {data.status === 'left' ? (
        <Notice tone="quiet" title="This patient left before being seen">
          {data.left?.reason}
        </Notice>
      ) : (
        <Notice
          title={data.status === 'ready' ? 'Ready for you' : 'Still waiting for the nurse'}
          action={
            <Button variant="primary" busy={start.isPending} onClick={() => start.mutate()}>
              Start consultation
            </Button>
          }
        >
          {data.status === 'ready'
            ? 'Measurements are in.'
            : 'You can start now; measurements can be added during the visit.'}
        </Notice>
      )}
      <Button variant="ghost" onClick={() => navigate('/')}>
        Back to today
      </Button>
    </div>
  );
}

function VisitHead({ visit, status }: { visit: Encounter; status?: React.ReactNode }) {
  return (
    <header className="patient-head" style={{ borderBottom: 'var(--hair) solid var(--ink)' }}>
      <div>
        <h1 className="patient-name">{visit.patient.name}</h1>
        <div className="patient-meta small">
          <span className="strong num" style={{ color: 'var(--ink)' }}>
            Token {visit.token}
          </span>
          <span>{person(visit.patient)}</span>
          <span className="num">{visit.patient.mrn}</span>
          <span>Arrived {time(visit.arrived_at)}</span>
          {visit.urgent ? <Tag tone="clash">Urgent</Tag> : null}
        </div>
      </div>
      {status}
    </header>
  );
}

function Addendum({ id, onClose }: { id: string; onClose: () => void }) {
  const [text, setText] = useState('');
  const save = useAction(() => api.post(`/encounters/${id}/addenda`, { text }), {
    success: 'Added to the note',
    invalidate: [['encounter', id]],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add to note"
      description="The signed note stays as it is. This is added below it with your name and the time, and the patient can read it."
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={text.trim().length < 3}
            onClick={() => save.mutate()}
          >
            Add
          </Button>
        </>
      }
    >
      <Textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Addition" autoFocus />
    </Dialog>
  );
}

/**
 * Saves the note a moment after typing stops. One request at a time, each carrying the revision the
 * server last confirmed, so a slow save can never overwrite a newer one.
 */
function useAutosave(visit: Encounter) {
  const [note, setNote] = useState<VisitNote>(visit.note);
  const [state, setState] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [problem, setProblem] = useState('');
  const [matches, setMatches] = useState<AllergyMatch[]>(visit.allergy_matches);
  const latest = useRef(note);
  const rev = useRef(visit.note_rev);
  const dirty = useRef(false);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    // Anything typed while a save is under way is picked up by the next turn of the loop.
    const saveUntilClean = async () => {
      while (dirty.current) {
        dirty.current = false;
        setState('saving');
        const body = {
          ...latest.current,
          rev: rev.current,
          prescription: latest.current.prescription.filter((m) => m.name.trim().length > 1),
        };
        try {
          const saved = await api.put<{ rev: number; allergy_matches: AllergyMatch[] }>(
            `/encounters/${visit.id}/note`,
            body,
          );
          rev.current = saved.rev;
          setMatches(saved.allergy_matches);
          setProblem('');
        } catch (err) {
          dirty.current = true;
          setProblem(errorMessage(err));
          setState('error');
          return false;
        }
      }
      setState('saved');
      return true;
    };
    running.current ??= saveUntilClean().finally(() => {
      running.current = null;
    });
    return running.current;
  }, [visit.id]);

  const change = useCallback(
    (patch: Partial<VisitNote>) => {
      setNote((n) => {
        latest.current = { ...n, ...patch };
        return latest.current;
      });
      dirty.current = true;
      setState('unsaved');
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 900);
    },
    [flush],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || running.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (dirty.current) void flush();
    };
  }, [flush]);

  return { note, change, flush, state, problem, matches, rev };
}

function OpenVisit({ visit }: { visit: Encounter }) {
  const navigate = useNavigate();
  const { note, change, flush, state, problem, matches, rev } = useAutosave(visit);
  const [reason, setReason] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const invalidate = [['encounter', visit.id], ['queue'], keys.today, keys.patient(visit.patient_id), ['lab']];
  const sign = useAction(
    async () => {
      if (!(await flush())) throw new ApiError(0, 'The note has not been saved yet. Save it before signing.');
      return api.post(`/encounters/${visit.id}/sign`, { rev: rev.current, allergy_reason: reason });
    },
    { success: 'Signed and added to the patient’s record', invalidate, quietError: true },
  );
  const pause = useAction(
    async () => {
      await flush();
      return api.post(`/encounters/${visit.id}/pause`);
    },
    { invalidate, onSuccess: () => navigate('/') },
  );
  const addDiagnosis = () => {
    const text = diagnosis.trim();
    if (text.length > 1 && !note.diagnoses.some((d) => d.text.toLowerCase() === text.toLowerCase()))
      change({ diagnoses: [...note.diagnoses, { text, code: '', provisional: false }] });
    setDiagnosis('');
  };
  const text = (k: 'complaint' | 'history' | 'examination' | 'assessment' | 'plan' | 'advice') => ({
    value: note[k],
    onChange: (e: { target: { value: string } }) => change({ [k]: e.target.value }),
  });
  const word = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', error: 'Not saved' }[state];
  const canSign = note.assessment.trim() || note.diagnoses.length;

  return (
    <div>
      <VisitHead
        visit={visit}
        status={
          <span className="small" aria-live="polite">
            <i
              className={`mark ${state === 'saved' ? 'fill-done' : state === 'error' ? 'fill-clash' : 'fill-busy'}`}
              aria-hidden="true"
            />{' '}
            {word}
          </span>
        }
      />
      <div className="cols cols-consult">
        <div className="form-grid consult-note">
          {state === 'error' ? (
            <div className="form-error" role="alert">
              {problem}{' '}
              <button type="button" className="link-btn" onClick={() => void flush()}>
                Try again
              </button>
            </div>
          ) : null}
          <Field label="Why they came">
            <Textarea style={{ minHeight: 64 }} {...text('complaint')} placeholder={visit.complaint} />
          </Field>
          <Field label="History">
            <Textarea {...text('history')} />
          </Field>
          <Field label="Examination">
            <Textarea {...text('examination')} />
          </Field>
          <div className="field">
            <label className="label" htmlFor="dx">
              Diagnosis
            </label>
            {note.diagnoses.length ? (
              <ul className="cluster" style={{ listStyle: 'none', padding: 0 }}>
                {note.diagnoses.map((d, i) => (
                  <li key={d.text} className="chip">
                    <span className="strong">{d.text}</span>
                    <button
                      type="button"
                      className="xs link-btn"
                      aria-pressed={d.provisional}
                      onClick={() =>
                        change({
                          diagnoses: note.diagnoses.map((x, j) =>
                            j === i ? { ...x, provisional: !x.provisional } : x,
                          ),
                        })
                      }
                    >
                      {d.provisional ? 'provisional' : 'confirmed'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${d.text}`}
                      onClick={() => change({ diagnoses: note.diagnoses.filter((_, j) => j !== i) })}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="input-group">
              <Input
                id="dx"
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDiagnosis();
                  }
                }}
                onBlur={addDiagnosis}
                placeholder="Type a diagnosis, then Enter"
              />
              <Button onClick={addDiagnosis}>Add</Button>
            </div>
          </div>
          <Field label="Assessment">
            <Textarea style={{ minHeight: 72 }} {...text('assessment')} />
          </Field>
          <Prescription items={note.prescription} onChange={(prescription) => change({ prescription })} />
          {matches.length ? (
            <div className="conflict-box" role="alert">
              <span className="label">
                <i className="mark fill-clash" aria-hidden="true" /> Possible allergy
              </span>
              {matches.map((m) => (
                <p key={m.medicine + m.allergy} style={{ marginTop: 6 }}>
                  <b>{m.medicine}</b> may match the listed allergy to <b>{m.allergy}</b>
                  {m.reaction ? ` (${m.reaction})` : ''}.
                </p>
              ))}
              <Field label="Reason to prescribe anyway" className="reason">
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Tolerated amoxicillin in 2024"
                />
              </Field>
              <p className="xs muted" style={{ marginTop: 6 }}>
                Allergy matches are based on medicine names only. Interactions and doses are not checked.
              </p>
            </div>
          ) : null}
          <Field label="Plan" hint="Clinic record only. Not shared with the patient.">
            <Textarea {...text('plan')} />
          </Field>
          <Field label="Advice for the patient" hint="Shared with the patient when you sign. Use everyday words.">
            <Textarea {...text('advice')} />
          </Field>
          <Field label="See them again on">
            <Input
              type="date"
              value={note.follow_up_on ?? ''}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => change({ follow_up_on: e.target.value || null })}
              style={{ maxWidth: 200 }}
            />
          </Field>
        </div>
        <Chart visit={visit} />
      </div>
      <div className="review-bar">
        <FormError error={sign.error ? errorMessage(sign.error) : undefined} />
        <div className="cluster consult-actions" style={{ marginTop: sign.error ? 12 : 0 }}>
          <Button
            variant="primary"
            busy={sign.isPending}
            disabled={!canSign || (matches.length > 0 && reason.trim().length < 5)}
            onClick={() => sign.mutate()}
          >
            Sign and finish
          </Button>
          <OrderTests visit={visit} />
          <Button variant="ghost" busy={pause.isPending} onClick={() => pause.mutate()}>
            Back to queue
          </Button>
          <span className="small muted">
            {!canSign
              ? 'Add a diagnosis or assessment to sign.'
              : 'Signed notes are final. Later changes are added as an addendum.'}
          </span>
        </div>
      </div>
    </div>
  );
}

const BLANK: RxItem = {
  name: '',
  dose: '',
  schedule: [1, 0, 1],
  timing: 'after_food',
  as_needed: false,
  days: 5,
  notes: '',
};

function Prescription({ items, onChange }: { items: RxItem[]; onChange: (items: RxItem[]) => void }) {
  const patch = (i: number, p: Partial<RxItem>) => onChange(items.map((m, j) => (j === i ? { ...m, ...p } : m)));
  return (
    <div className="field">
      <span className="label">Prescription</span>
      {items.map((m, i) => (
        <fieldset key={i} className="rx">
          <legend className="visually-hidden">Medicine {i + 1}</legend>
          <Input
            aria-label="Medicine"
            value={m.name}
            onChange={(e) => patch(i, { name: e.target.value })}
            placeholder="Medicine"
            className="rx-name"
            autoFocus={!m.name}
          />
          <Input
            aria-label="Strength"
            value={m.dose}
            onChange={(e) => patch(i, { dose: e.target.value })}
            placeholder="500 mg"
            className="rx-dose"
          />
          <Button
            variant="icon"
            className="rx-x"
            aria-label={`Remove ${m.name || 'medicine'}`}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <X size={16} />
          </Button>
          <div className="rx-when">
            {(['Morning', 'Noon', 'Night'] as const).map((slot, n) => (
              <Select
                key={slot}
                aria-label={slot}
                value={m.schedule[n]}
                onChange={(e) =>
                  patch(i, {
                    schedule: m.schedule.map((v, k) => (k === n ? Number(e.target.value) : v)) as RxItem['schedule'],
                  })
                }
              >
                {[0, 1, 2, 3].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </Select>
            ))}
            <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
          </div>
          <Select
            aria-label="With food"
            value={m.timing}
            onChange={(e) => patch(i, { timing: e.target.value as RxItem['timing'] })}
          >
            {(['after_food', 'before_food', 'with_food', 'any'] as const).map((t) => (
              <option key={t} value={t}>
                {TIMING[t] || 'any time'}
              </option>
            ))}
          </Select>
          <span className="cluster" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <Input
              type="number"
              min={1}
              max={365}
              aria-label="Days"
              value={m.days ?? ''}
              onChange={(e) =>
                patch(i, { days: e.target.value ? Math.min(365, Math.max(1, Number(e.target.value))) : null })
              }
              style={{ width: 76 }}
            />
            <span className="small">days</span>
          </span>
          <Check
            label="when needed"
            checked={m.as_needed}
            onChange={(e) => patch(i, { as_needed: e.target.checked })}
          />
        </fieldset>
      ))}
      <div>
        <Button size="sm" variant="ghost" onClick={() => onChange([...items, BLANK])}>
          <Plus size={14} /> Add medicine
        </Button>
      </div>
    </div>
  );
}

function OrderTests({ visit }: { visit: Encounter }) {
  const [open, setOpen] = useState(false);
  const services = useServices();
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [urgent, setUrgent] = useState(false);
  const active = visit.orders.filter((o) => o.status !== 'cancelled').map((o) => o.name);
  const tests = (services.data ?? []).filter((s) => s.category === 'lab' && s.active);
  const total = tests.filter((t) => picked.includes(t.id)).reduce((n, t) => n + t.price, 0);
  const order = useAction(() => api.post(`/encounters/${visit.id}/orders`, { service_ids: picked, note, urgent }), {
    success: 'Sent to the laboratory and added to the bill',
    invalidate: [['encounter', visit.id], ['lab'], ['invoices']],
    onSuccess: () => {
      setOpen(false);
      setPicked([]);
    },
    quietError: true,
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>Order tests{active.length ? ` (${active.length})` : ''}</Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Order tests"
        description={active.length ? `Already ordered: ${active.join(', ')}` : undefined}
        footer={
          <>
            <b className="num" style={{ marginRight: 'auto', alignSelf: 'center' }}>
              {rupees(total)}
            </b>
            <Button onClick={() => setOpen(false)}>Close</Button>
            <Button variant="primary" disabled={!picked.length} busy={order.isPending} onClick={() => order.mutate()}>
              Send to laboratory
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <FormError error={order.error ? errorMessage(order.error) : undefined} />
          <div className="stack" style={{ gap: 10 }}>
            {tests.map((t) => (
              <Check
                key={t.id}
                disabled={active.includes(t.name)}
                checked={picked.includes(t.id)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))}
                label={
                  <>
                    {t.name} <span className="muted num">{rupees(t.price)}</span>
                  </>
                }
              />
            ))}
          </div>
          <Field label="Note for the laboratory (optional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Fasting since 8 pm" />
          </Field>
          <Check label="Urgent" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
        </div>
      </Dialog>
    </>
  );
}

function Chart({ visit }: { visit: Encounter }) {
  const pid = visit.patient_id;
  const allergies = useAllergies(pid);
  const meds = useMedications(pid);
  const visits = useEncounters(pid);
  const brief = useBrief(pid);
  const current = (meds.data ?? []).filter((m) => m.status === 'active');
  const past = (visits.data ?? []).filter((v) => v.id !== visit.id && v.status === 'completed').slice(0, 4);
  const flags = brief.data?.brief?.flags.filter((f) => f.kind === 'conflict') ?? [];
  const reason = brief.data?.brief?.sections.find((s) => s.key === 'reason')?.items[0]?.text;
  const questions = brief.data?.brief?.sections.find((s) => s.key === 'questions')?.items ?? [];
  return (
    <aside className="stack consult-chart small">
      <section>
        <h2 className="label">Today</h2>
        {visit.vitals.length ? (
          <dl className="kv num">
            {visit.vitals.map((v) => (
              <div key={v.id} style={{ display: 'contents' }}>
                <dt>{kindLabel(v.type)}</dt>
                <dd>
                  <b>{readingText(v)}</b> {v.unit}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="muted">No measurements yet.</p>
        )}
        {visit.triage?.note ? (
          <p style={{ marginTop: 6 }}>
            {visit.triage.note} <span className="muted">— {visit.triage.by.name}</span>
          </p>
        ) : null}
      </section>
      <section>
        <h2 className="label">Allergies</h2>
        {allergies.data?.length ? (
          allergies.data.map((a) => (
            <p key={a.id} className="clash-text">
              <b>{a.substance}</b>
              {a.reaction ? `, ${a.reaction.toLowerCase()}` : ''}
              {a.source === 'patient_reported' ? <span className="muted"> · patient reported</span> : null}
            </p>
          ))
        ) : allergies.data ? (
          <p className="muted">None listed. Ask.</p>
        ) : null}
        {flags.map((f) => (
          <p key={f.id} className="clash-text">
            <Link to={`/patients/${pid}/brief`}>{f.title}</Link>
          </p>
        ))}
      </section>
      {reason ? (
        <section>
          <h2 className="label">In their words</h2>
          <p dir="auto">“{reason}”</p>
          {questions.length ? (
            <ul style={{ paddingLeft: 16, marginTop: 6 }}>
              {questions.map((q) => (
                <li key={q.text} dir="auto">
                  {q.text}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      <section>
        <h2 className="label">Takes now</h2>
        {current.length ? (
          <ul className="list">
            {current.map((m) => (
              <li key={m.id} className="spread" style={{ padding: '5px 0' }}>
                <span>
                  {m.name} <span className="muted">{m.dose}</span>
                </span>
                <span className="num">{m.schedule.some(Boolean) ? m.schedule.join('-') : 'SOS'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing listed.</p>
        )}
      </section>
      {past.length ? (
        <section>
          <h2 className="label">Earlier visits</h2>
          <ul className="list">
            {past.map((v) => (
              <li key={v.id} style={{ padding: '5px 0' }}>
                <Link to={`/consult/${v.id}`} target="_blank">
                  {day(v.day)}
                </Link>{' '}
                {v.diagnoses.map((d) => d.text).join(', ') || v.complaint}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Link to={`/patients/${pid}`} target="_blank">
        Open the full record in a new tab
      </Link>
    </aside>
  );
}
