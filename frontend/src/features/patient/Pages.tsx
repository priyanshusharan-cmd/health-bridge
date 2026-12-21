import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  Button,
  Dialog,
  Empty,
  ErrorState,
  Field,
  FormError,
  Input,
  PageHead,
  Segmented,
  Select,
  Skeleton,
  Textarea,
  fillFor,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { TIMING, ago, day, firstName, longDay, plural, rupees, time, when } from '../../lib/format';
import {
  keys,
  useAction,
  useAppointments,
  useDoctors,
  useEncounters,
  useInstructions,
  useIntake,
  useLanguages,
  useMedications,
  useMyPlace,
  useOverview,
  usePatientInvoices,
  useSlots,
} from '../../lib/queries';
import { useSite } from '../../lib/site';
import type { Appointment, Instruction, Overview, StepKey, StepState, VisitMode } from '../../lib/types';
import { useNow } from '../../lib/useNow';
import { CarePlanPage } from '../shared/CarePlan';
import { VisitList, invoiceTag } from '../shared/Documents';
import { DoseStrip, HealthPage } from '../shared/Health';
import { RecordViewer, RecordsPage } from '../shared/Records';

/* ---------- Home ---------- */

interface NextStep {
  title: string;
  body: string;
  to: string;
  action: string;
}

function nextStep(o: Overview, instruction: Instruction | undefined): NextStep | null {
  const state = (k: StepKey) => o.card.progress.steps.find((s) => s.key === k)!.state;
  if (instruction && !instruction.acknowledgement)
    return {
      title: `${instruction.author.name} sent you instructions`,
      body: 'Read them, then say whether they are clear.',
      to: '/care-plan',
      action: 'Read instructions',
    };
  if (o.counts.unread_messages)
    return {
      title: `You have ${plural(o.counts.unread_messages, 'unread message')}`,
      body: 'Your care team wrote to you.',
      to: '/messages',
      action: 'Read messages',
    };
  if (state('intake') === 'empty')
    return {
      title: 'Say why you are coming in',
      body: 'Two minutes now saves you repeating it at the clinic. Write it the way you would say it.',
      to: '/visit',
      action: 'Describe the problem',
    };
  if (state('records') === 'empty')
    return {
      title: 'Add your earlier reports',
      body: 'A photo of a paper report is enough. Your doctor reads them before you meet.',
      to: '/records',
      action: 'Add records',
    };
  if (!o.card.next_visit)
    return {
      title: 'Book your next visit',
      body: 'Pick a time that suits you from the open slots.',
      to: '/visits',
      action: 'See open times',
    };
  if (o.open_tasks[0])
    return {
      title: o.open_tasks[0].title,
      body: o.open_tasks[0].due_date ? `Due ${day(o.open_tasks[0].due_date)}.` : 'From your care plan.',
      to: '/care-plan',
      action: 'Open care plan',
    };
  return null;
}

const STEP: Record<StepKey, { label: string; to: string; words: Partial<Record<StepState, string>> }> = {
  intake: { label: 'Your visit details', to: '/visit', words: { done: 'Shared', empty: 'Not written yet' } },
  records: {
    label: 'Your records',
    to: '/records',
    words: { done: 'Added', empty: 'None added', busy: 'Reading a file' },
  },
  brief: {
    label: 'Prepared for the doctor',
    to: '/visit',
    words: { done: 'Ready', current: 'Not sent yet', stale: 'Being updated', empty: 'After your details' },
  },
  review: {
    label: 'Doctor’s review',
    to: '/messages',
    words: { done: 'Reviewed', current: 'Waiting', flag: 'Waiting', empty: 'Not yet' },
  },
  instructions: {
    label: 'Your instructions',
    to: '/care-plan',
    words: { done: 'Ready to read', current: 'Being written', empty: 'After the visit' },
  },
};

export function PatientHome() {
  const user = useUser();
  const overview = useOverview(user.id);
  const place = useMyPlace();
  const instructions = useInstructions(user.id);
  const meds = useMedications(user.id);
  const bills = usePatientInvoices(user.id);
  if (overview.isPending) return <Skeleton lines={8} height={24} />;
  if (overview.error) return <ErrorState error={overview.error} retry={overview.refetch} />;
  const o = overview.data;
  const current = instructions.data?.find((i) => i.status === 'published');
  const step = nextStep(o, current);
  const visit = o.card.next_visit;
  const today = (meds.data ?? []).filter((m) => m.status === 'active');
  const due = (bills.data ?? []).filter((b) => b.balance > 0 && b.status !== 'void');
  const live = place.data?.visit;

  return (
    <div className="stack-lg">
      <PageHead
        title={firstName(user.name)}
        tab="Home"
        sub={
          visit
            ? `Next visit ${when(visit.starts_at)}, ${visit.mode === 'video' ? 'by video' : visit.location}`
            : `${longDay(new Date())} · No visit booked`
        }
        actions={
          <Link to="/visits" className="btn">
            {visit ? 'Change or book' : 'Book a visit'}
          </Link>
        }
      />
      {live ? (
        <section className="live" aria-live="polite">
          <div>
            <span className="label">Your token</span>
            <div className="token num">{live.token}</div>
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <span className="strong" style={{ fontSize: 'var(--t-xl)', lineHeight: 1.2 }}>
              {live.status === 'in_consult'
                ? `${live.clinician.name} is with you now`
                : live.ahead === 0
                  ? 'You are next'
                  : `${plural(live.ahead, 'person', 'people')} ahead of you`}
            </span>
            <span>
              {live.clinician.name}, {live.clinic}
              {live.now_serving && live.status !== 'in_consult' ? ` · now seeing token ${live.now_serving}` : ''}
            </span>
            {live.status === 'waiting' ? (
              <span className="small muted">A nurse will take your measurements first.</span>
            ) : null}
          </div>
        </section>
      ) : null}
      <nav className="steps-wide" aria-label="Where your visit stands">
        {o.card.progress.steps.map((s) => (
          <Link key={s.key} to={STEP[s.key].to}>
            <i
              className={s.key === 'review' && s.state === 'flag' ? 'fill-wait' : fillFor(s.state)}
              aria-hidden="true"
            />
            <span>
              <span className="strong small" style={{ display: 'block' }}>
                {STEP[s.key].label}
              </span>
              <span className="xs muted">
                {s.key === 'review' && o.card.progress.brief_status === 'flagged'
                  ? 'Your doctor has a question'
                  : (STEP[s.key].words[s.state] ?? 'In progress')}
              </span>
            </span>
          </Link>
        ))}
      </nav>
      <div className="home-grid">
        <div className="stack-lg">
          {step ? (
            <section className="next-step">
              <h2 style={{ fontSize: 'var(--t-xl)', lineHeight: 1.25 }}>{step.title}</h2>
              <p>{step.body}</p>
              <div>
                <Link to={step.to} className="btn btn-primary">
                  {step.action}
                </Link>
              </div>
            </section>
          ) : (
            <section className="next-step">
              <h2 style={{ fontSize: 'var(--t-xl)', lineHeight: 1.25 }}>You are ready for your visit</h2>
              <p>Your doctor has what you shared. Add anything new and it reaches them straight away.</p>
            </section>
          )}
          {current ? (
            <section>
              <div className="section-head">
                <h2>What your doctor asked you to do</h2>
                <Link to="/care-plan" className="small">
                  Care plan
                </Link>
              </div>
              <p
                className="prose"
                dir="auto"
                lang={current.translated ? current.language : 'en'}
                style={{ fontSize: 'var(--t-lg)' }}
              >
                {current.translated || current.plain}
              </p>
              <p className="small muted" style={{ marginTop: 8 }}>
                {current.author.name}, {ago(current.published_at ?? current.created_at)}
              </p>
            </section>
          ) : null}
        </div>
        <aside className="stack-lg">
          <section>
            <div className="section-head">
              <h2>Your medicines</h2>
              <Link to="/health" className="small">
                Health
              </Link>
            </div>
            {today.length ? (
              <ul className="list">
                {today.slice(0, 5).map((m) => (
                  <li key={m.id} className="spread" style={{ padding: '10px 0' }}>
                    <span style={{ minWidth: 0 }}>
                      <span className="strong small">{m.name}</span> <span className="small muted">{m.dose}</span>
                      <span className="xs muted" style={{ display: 'block' }}>
                        {TIMING[m.timing]}
                      </span>
                    </span>
                    <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">
                None listed. <Link to="/health">Add what you take</Link> so it can be checked against anything new.
              </p>
            )}
          </section>
          {due.length ? (
            <section>
              <div className="section-head">
                <h2>To pay</h2>
              </div>
              {due.map((b) => (
                <Link key={b.id} to={`/bills/${b.id}`} className="spread" style={{ padding: '6px 0' }}>
                  <span className="small">{b.items.map((i) => i.name).join(', ')}</span>
                  <b className="num">{rupees(b.balance)}</b>
                </Link>
              ))}
              <p className="xs muted" style={{ marginTop: 6 }}>
                Pay at the front desk.
              </p>
            </section>
          ) : null}
          <section>
            <div className="section-head">
              <h2>Your care team</h2>
            </div>
            {o.care_team.length ? (
              <ul className="list small">
                {o.care_team.map((m) => (
                  <li key={m.id} style={{ padding: '6px 0' }}>
                    <b>{m.name}</b>{' '}
                    <span className="muted">
                      {m.specialty}
                      {m.online ? ' · online now' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">
                You have not joined a clinic yet. Ask for an invitation link, or give the front desk this email address:{' '}
                {user.email}
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

/* ---------- Visit details ---------- */

export function VisitDetails() {
  const user = useUser();
  const { data, isPending, error, refetch } = useIntake(user.id);
  return (
    <div className="stack-lg">
      <PageHead
        title="Visit details"
        sub="Write it the way you would say it. Any language is fine; your doctor sees your own words."
      />
      {isPending ? <Skeleton lines={6} /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <DetailsForm key={data.current?.id ?? 'new'} current={data.current} history={data.history} /> : null}
    </div>
  );
}

function DetailsForm({
  current,
  history,
}: {
  current: import('../../lib/types').Intake | null;
  history: import('../../lib/types').Intake[];
}) {
  const site = useSite();
  const user = useUser();
  const navigate = useNavigate();
  const languages = useLanguages();
  const [fresh, setFresh] = useState(false);
  const [form, setForm] = useState({
    reason: current?.reason ?? '',
    duration: current?.duration ?? '',
    questions: current?.questions ?? '',
    language: current?.language ?? user.language,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = useAction(
    async () => {
      await api.put(`/patients/${user.id}/intake`, { ...form, new_visit: fresh });
      await api.post(`/patients/${user.id}/brief`, {});
    },
    {
      success: 'Sent. Your doctor sees this before your visit.',
      invalidate: [keys.patient(user.id)],
      onSuccess: () => navigate('/'),
      quietError: true,
    },
  );
  const err = (k: string) => fieldError(save.error, k);
  return (
    <div className="cols cols-2">
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {current ? (
          <Segmented
            label="Which visit"
            value={fresh ? 'new' : 'same'}
            onChange={(v) => {
              setFresh(v === 'new');
              setForm((f) =>
                v === 'new'
                  ? { ...f, reason: '', duration: '', questions: '' }
                  : {
                      reason: current.reason,
                      duration: current.duration,
                      questions: current.questions,
                      language: current.language,
                    },
              );
            }}
            options={[
              { value: 'same', label: 'Update this visit' },
              { value: 'new', label: 'A new problem' },
            ]}
          />
        ) : null}
        <FormError error={save.error && !err('reason') ? errorMessage(save.error) : undefined} />
        <Field
          label="What is bothering you?"
          error={err('reason')}
          hint="What you feel, where, what makes it better or worse."
        >
          <Textarea
            value={form.reason}
            onChange={set('reason')}
            style={{ minHeight: 160 }}
            placeholder="I get breathless when I climb the stairs at work, and I am tired by lunchtime."
          />
        </Field>
        <Field label="Since when?" error={err('duration')}>
          <Input value={form.duration} onChange={set('duration')} placeholder="About two weeks" />
        </Field>
        <Field
          label="What do you want to ask?"
          error={err('questions')}
          hint="One question on each line. They reach the doctor so none gets forgotten."
        >
          <Textarea value={form.questions} onChange={set('questions')} placeholder="Do I need to change my tablets?" />
        </Field>
        <Field label="Language you wrote in">
          <Select value={form.language} onChange={set('language')}>
            {(languages.data ?? []).map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="form-actions">
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!form.reason.trim()}>
            Send to my doctor
          </Button>
          {current && !fresh ? <span className="small muted">Last sent {ago(current.updated_at)}</span> : null}
        </div>
      </form>
      <aside className="stack-lg small">
        <section>
          <div className="section-head">
            <h2>Also worth adding</h2>
          </div>
          <ul className="list">
            <li style={{ padding: '8px 0' }}>
              <Link to="/records">Earlier reports and prescriptions</Link>
            </li>
            <li style={{ padding: '8px 0' }}>
              <Link to="/health">Medicines you take, and allergies</Link>
            </li>
            <li style={{ padding: '8px 0' }}>
              <Link to="/health">Readings from home, such as blood pressure</Link>
            </li>
          </ul>
        </section>
        {history.length ? (
          <section>
            <div className="section-head">
              <h2>Earlier visits</h2>
            </div>
            <ul className="list">
              {history.map((h) => (
                <li key={h.id} style={{ padding: '8px 0' }}>
                  <span className="muted">{day(h.created_at, { year: true })}</span>
                  <p className="clamp-2" dir="auto">
                    {h.reason}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <p className="muted">
          This form is not monitored in real time. For chest pain, trouble breathing or heavy bleeding, call{' '}
          {site.data?.emergency_number ?? 'your local emergency number'} now.
        </p>
      </aside>
    </div>
  );
}

/* ---------- Appointments and past visits ---------- */

export function Visits() {
  const user = useUser();
  const { data, isPending, error, refetch } = useAppointments(user.id);
  const past = useEncounters(user.id);
  const [booking, setBooking] = useState(false);
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const now = useNow();
  const upcoming = (data?.appointments ?? [])
    .filter((a) => a.status === 'booked' && Date.parse(a.ends_at) > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const cancelled = (data?.appointments ?? []).filter((a) => a.status === 'cancelled' && Date.parse(a.starts_at) > now);
  return (
    <div className="stack-lg">
      <PageHead
        title="Appointments"
        sub={upcoming.length ? `${plural(upcoming.length, 'visit')} booked` : 'Nothing booked'}
        actions={
          <Button variant="primary" onClick={() => setBooking(true)}>
            Book a visit
          </Button>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={4} height={24} /> : null}
      {upcoming.length ? (
        <ul className="list">
          {upcoming.map((a) => (
            <li key={a.id} className="spread" style={{ padding: '18px 0', flexWrap: 'wrap' }}>
              <div>
                <div className="display num" style={{ fontSize: '1.75rem' }}>
                  {when(a.starts_at)}
                </div>
                <p style={{ marginTop: 8 }}>
                  {a.clinician?.name} <span className="muted">· {a.mode === 'video' ? 'Video call' : a.location}</span>
                </p>
                {a.reason ? <p className="small muted">{a.reason}</p> : null}
              </div>
              <Button size="sm" onClick={() => setCancelling(a)}>
                Cancel visit
              </Button>
            </li>
          ))}
        </ul>
      ) : data ? (
        <Empty
          title="No visit booked"
          action={
            <Button variant="primary" onClick={() => setBooking(true)}>
              See open times
            </Button>
          }
        >
          Choose a doctor and a time. Your booking is confirmed immediately.
        </Empty>
      ) : null}
      {cancelled.map((a) => (
        <p key={a.id} className="small muted">
          {when(a.starts_at)} with {a.clinician?.name} was cancelled
          {a.cancelled?.by ? ` by ${a.cancelled.by.id === user.id ? 'you' : a.cancelled.by.name}` : ''}
          {a.cancelled?.reason ? `: ${a.cancelled.reason}` : '.'}
        </p>
      ))}
      <section>
        <div className="section-head">
          <h2>Past visits</h2>
        </div>
        {past.isPending ? <Skeleton lines={3} /> : null}
        {past.data?.length ? (
          <VisitList rows={past.data} to={(id) => `/visits/${id}`} />
        ) : past.data ? (
          <p className="muted">Visit summaries and prescriptions appear here once your doctor signs them.</p>
        ) : null}
      </section>
      {booking ? <BookingDialog pid={user.id} onClose={() => setBooking(false)} /> : null}
      {cancelling ? <CancelDialog appt={cancelling} pid={user.id} onClose={() => setCancelling(null)} /> : null}
    </div>
  );
}

function CancelDialog({ appt, pid, onClose }: { appt: Appointment; pid: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/appointments/${appt.id}/cancel`, { reason }), {
    success: 'Visit cancelled',
    invalidate: [keys.patient(pid), ['slots'], ['desk'], ['queue']],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Cancel this visit?"
      description={`${when(appt.starts_at)} with ${appt.clinician?.name ?? 'your doctor'}. The time goes back to other patients.`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel visit
          </Button>
        </>
      }
    >
      <Field label="Reason (optional)">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}

/** Used by patients for themselves and by the front desk for anyone registered. */
export function BookingDialog({ pid, who, onClose }: { pid: string; who?: string; onClose: () => void }) {
  const doctors = useDoctors();
  const [picked, setPicked] = useState<string | null>(null);
  const doctorId = picked ?? doctors.data?.[0]?.id;
  const slots = useSlots(doctorId);
  const [slot, setSlot] = useState<string | null>(null);
  const [mode, setMode] = useState<VisitMode | null>(null);
  const [reason, setReason] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const byDay = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const s of slots.data?.slots ?? []) {
      const k = new Date(s).toDateString();
      out.set(k, [...(out.get(k) ?? []), s]);
    }
    return out;
  }, [slots.data]);
  const days = [...byDay.keys()];
  const chosenDay = date && byDay.has(date) ? date : days[0];
  const modes = (slots.data?.modes ?? []) as VisitMode[];
  const chosenMode = mode && modes.includes(mode) ? mode : modes[0];
  const book = useAction(
    () =>
      api.post(`/patients/${pid}/appointments`, { clinician_id: doctorId, starts_at: slot, mode: chosenMode, reason }),
    {
      success: () => `Booked for ${when(slot!)}`,
      invalidate: [keys.patient(pid), ['slots'], ['desk'], ['queue'], ['schedule']],
      onSuccess: onClose,
      quietError: true,
    },
  );
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={who ? `Book for ${who}` : 'Book a visit'}
      footer={
        <>
          <span className="small muted" style={{ marginRight: 'auto', alignSelf: 'center' }}>
            {slot
              ? `${when(slot)}, ${chosenMode === 'video' ? 'video call' : slots.data?.location || 'at the clinic'}`
              : 'Choose a time'}
          </span>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={book.isPending} disabled={!slot} onClick={() => book.mutate()}>
            Book visit
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={book.error ? errorMessage(book.error) : undefined} />
        {doctors.data && !doctors.data.length ? (
          <p className="muted">You are not registered at a clinic yet. Ask your clinic for an invitation link.</p>
        ) : null}
        <Field label="Doctor">
          <Select
            value={doctorId ?? ''}
            onChange={(e) => {
              setPicked(e.target.value);
              setSlot(null);
              setDate(null);
            }}
          >
            {(doctors.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.specialty ? `, ${d.specialty}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        {slots.isFetching && !slots.data ? <Skeleton lines={3} height={30} /> : null}
        {slots.data && !days.length ? (
          <p className="muted">No open times in the next three weeks. Try another doctor.</p>
        ) : null}
        {days.length ? (
          <>
            <div className="day-tabs" role="group" aria-label="Day">
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  className="day-tab"
                  aria-pressed={d === chosenDay}
                  onClick={() => {
                    setDate(d);
                    setSlot(null);
                  }}
                >
                  <span className="xs">{new Date(d).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <b>{new Date(d).getDate()}</b>
                  <span className="xs">{new Date(d).toLocaleDateString(undefined, { month: 'short' })}</span>
                </button>
              ))}
            </div>
            <div className="slot-grid" role="group" aria-label="Time">
              {(byDay.get(chosenDay!) ?? []).map((s) => (
                <button key={s} type="button" className="slot-btn" aria-pressed={s === slot} onClick={() => setSlot(s)}>
                  {time(s)}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {modes.length > 1 ? (
          <Segmented
            label="Kind of visit"
            value={chosenMode!}
            onChange={setMode}
            options={[
              { value: 'in_person', label: 'At the clinic' },
              { value: 'video', label: 'Video call' },
            ]}
          />
        ) : null}
        <Field label="Reason (optional)">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Follow-up after blood test"
            maxLength={300}
          />
        </Field>
      </div>
    </Dialog>
  );
}

/* ---------- Bills ---------- */

export function Bills() {
  const user = useUser();
  const { data, isPending, error, refetch } = usePatientInvoices(user.id);
  const due = (data ?? []).filter((b) => b.status !== 'void').reduce((n, b) => n + b.balance, 0);
  return (
    <div className="stack-lg">
      <PageHead title="Bills" sub={due ? `${rupees(due)} to pay at the front desk` : 'Nothing to pay'} />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={4} height={24} /> : null}
      {data && !data.length ? <p className="muted">Invoices and receipts from your clinic appear here.</p> : null}
      <ul className="list">
        {(data ?? []).map((b) => (
          <li key={b.id}>
            <Link to={`/bills/${b.id}`} className="row-link spread">
              <span style={{ minWidth: 0 }}>
                <span className="strong">{b.items.map((i) => i.name).join(', ')}</span>
                <span className="small muted num" style={{ display: 'block' }}>
                  {b.number} · {day(b.created_at, { year: true })}
                </span>
              </span>
              <span className="cluster num" style={{ flexWrap: 'nowrap' }}>
                {rupees(b.balance || b.total)} {invoiceTag(b)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Thin wrappers over shared pages ---------- */

const Page = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => (
  <div className="stack-lg">
    <PageHead title={title} sub={sub} />
    {children}
  </div>
);

export function MyRecords() {
  return (
    <Page title="Records" sub="Reports, prescriptions and scans, visible to you and your doctors.">
      <RecordsPage pid={useUser().id} />
    </Page>
  );
}
export function MyRecord() {
  return <RecordViewer pid={useUser().id} rid={useParams().rid ?? ''} />;
}
export function MyHealth() {
  return (
    <Page title="Health" sub="What you take, what you react to, and what you measure at home.">
      <HealthPage pid={useUser().id} />
    </Page>
  );
}
export function MyCarePlan() {
  return (
    <Page title="Care plan" sub="What your doctor asked you to do.">
      <CarePlanPage pid={useUser().id} />
    </Page>
  );
}

export function WhoLooked() {
  const user = useUser();
  const { data, isPending } = useQuery({
    queryKey: keys.area(user.id, 'access'),
    queryFn: () =>
      api.get<{ id: string; user: { name: string; role: string }; what: string; at: string }[]>(
        `/patients/${user.id}/access-log`,
      ),
  });
  const role: Record<string, string> = {
    clinician: 'doctor',
    reception: 'front desk',
    nurse: 'nurse',
    lab: 'laboratory',
    admin: 'administrator',
  };
  return (
    <section className="section">
      <div className="section-head">
        <h2>Who opened your record</h2>
      </div>
      {isPending ? <Skeleton lines={3} /> : null}
      {data && !data.length ? <p className="muted">No one at the clinic has opened your record yet.</p> : null}
      <ul className="list small">
        {(data ?? []).slice(0, 20).map((v) => (
          <li key={v.id} className="spread" style={{ padding: '8px 0' }}>
            <span>
              <b>{v.user.name}</b> <span className="muted">({role[v.user.role] ?? v.user.role})</span> opened your{' '}
              {v.what === 'export' ? 'exported record' : v.what}
            </span>
            <span className="muted num">{when(v.at)}</span>
          </li>
        ))}
      </ul>
      {data?.some((v) => v.user.role === 'admin') ? (
        <p className="xs muted">Administrators see contact and billing details only.</p>
      ) : null}
    </section>
  );
}
