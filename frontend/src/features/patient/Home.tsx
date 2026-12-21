import { Link } from 'react-router';
import { ErrorState, PageHead, Skeleton, fillFor } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { TIMING, ago, day, firstName, longDay, plural, rupees, when } from '../../lib/format';
import { useInstructions, useMedications, useMyPlace, useOverview, usePatientInvoices } from '../../lib/queries';
import type { Instruction, Overview, StepKey, StepState } from '../../lib/types';
import { DoseStrip } from '../shared/Medications';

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
            : `${longDay(new Date())} · ${live ? 'You are checked in' : 'No visit booked'}`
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
