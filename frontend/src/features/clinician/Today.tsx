import { useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { DayStaff, type StaffEvent } from '../../components/score';
import { Button, Empty, ErrorState, Legend, PageHead, Skeleton, Staff, cx } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { longDay, when } from '../../lib/format';
import { api } from '../../lib/api';
import { useAction, useBrief, useClinicSetup, useQueue, useToday } from '../../lib/queries';
import type { PatientCard, QueueCard } from '../../lib/types';
import { QueueList, QueueRow as InClinicRow } from '../staff/Queue';
import { BriefPreview } from '../shared/Brief';

function visitFill(card: PatientCard | undefined): string {
  if (!card) return 'fill-none';
  if (card.progress.conflicts || card.progress.brief_status === 'flagged') return 'fill-clash';
  if (card.progress.brief_status === 'approved') return 'fill-done';
  if (card.progress.brief_status === 'pending') return 'fill-you';
  return 'fill-stale';
}

export function Today() {
  const { data, isPending, error, refetch } = useToday();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { is_admin } = useUser();
  const queue = useMemo(() => [...(data?.needs_you ?? []), ...(data?.all_clear ?? [])], [data]);
  const selectedId = params.get('p') ?? queue[0]?.patient.id;
  const index = queue.findIndex((c) => c.patient.id === selectedId);
  const setup = useClinicSetup(is_admin && !!data && !queue.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.closest('input, textarea, select, [contenteditable], [role="dialog"]') ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (!queue.length) return;
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        const next = Math.min(queue.length - 1, Math.max(0, index + (e.key === 'j' ? 1 : -1)));
        setParams({ p: queue[next].patient.id }, { replace: true });
        document.getElementById(`q-${queue[next].patient.id}`)?.scrollIntoView({ block: 'nearest' });
      }
      if (e.key === 'Enter' && selectedId && target === document.body) navigate(`/patients/${selectedId}/brief`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [queue, index, selectedId, setParams, navigate]);

  const events: StaffEvent[] = (data?.visits_today ?? []).map((v) => ({
    id: v.id,
    start: v.starts_at,
    end: v.ends_at,
    label: v.patient_name.split(' ')[0],
    sub: v.status === 'completed' ? 'Seen' : v.mode === 'video' ? 'Video' : undefined,
    fill: v.status === 'completed' ? 'fill-done' : visitFill(queue.find((c) => c.patient.id === v.patient_id)),
    to: `/?p=${v.patient_id}`,
  }));

  const counts = data?.counts;
  const sub = counts
    ? [
        longDay(new Date()),
        `${counts.visits_today} visit${counts.visits_today === 1 ? '' : 's'} today`,
        `${data.needs_you.length} need${data.needs_you.length === 1 ? 's' : ''} you`,
      ].join(' · ')
    : longDay(new Date());

  return (
    <div>
      <PageHead title="Today" sub={sub} actions={<Legend compact />} />
      {error ? (
        <div style={{ paddingTop: 24 }}>
          <ErrorState error={error} retry={refetch} />
        </div>
      ) : null}
      {isPending ? (
        <div className="cols cols-today">
          <div>
            <Skeleton lines={6} height={40} />
          </div>
          <div>
            <Skeleton lines={8} />
          </div>
          <div>
            <Skeleton lines={4} />
          </div>
        </div>
      ) : null}
      <InClinic />
      {data && !queue.length ? (
        <Empty
          title="No patients on your care list yet"
          action={
            <div className="cluster">
              <Button variant="primary" onClick={() => navigate('/invitations')}>
                Invite a patient
              </Button>
              {setup.data?.steps.some((s) => !s.done) ? (
                <Button onClick={() => navigate('/clinic')}>Set up your clinic</Button>
              ) : null}
            </div>
          }
        >
          Invite patients by email. Once they accept, their visit details and records appear here before each
          appointment.
        </Empty>
      ) : null}
      {data && queue.length ? (
        <div className="cols cols-today">
          <section aria-label="Patient queue">
            <div className="spread label muted" style={{ padding: '4px 0 10px' }}>
              <span>{data.needs_you.length ? 'Needs you' : 'All clear'}</span>
              <span className="hide-sm">Details · Records · Brief · Review · Instructions</span>
            </div>
            <ul className="bare">
              {queue.map((card, i) => (
                <QueueRow
                  key={card.patient.id}
                  card={card}
                  selected={card.patient.id === selectedId}
                  dividerBefore={i === data.needs_you.length && i > 0}
                  onSelect={() => setParams({ p: card.patient.id }, { replace: true })}
                />
              ))}
            </ul>
            <p className="xs faint" style={{ marginTop: 16 }}>
              <span className="kbd">J</span> <span className="kbd">K</span> move through the queue ·{' '}
              <span className="kbd">Enter</span> opens the brief
            </p>
          </section>
          <section aria-label="Selected patient">
            {selectedId ? <SelectedBrief card={queue[index] ?? queue[0]} /> : null}
          </section>
          <section aria-label="Today's visits">
            <span className="label muted">Day</span>
            {events.length ? (
              <DayStaff events={events} pxPerHour={92} />
            ) : (
              <p className="small muted" style={{ marginTop: 12 }}>
                No visits booked today.
              </p>
            )}
            <Link to="/schedule" className="small" style={{ display: 'inline-block', marginTop: 16 }}>
              Full schedule
            </Link>
          </section>
        </div>
      ) : null}
    </div>
  );
}

/** People physically here for this doctor, in the order to see them. */
function InClinic() {
  const user = useUser();
  const navigate = useNavigate();
  const { data } = useQueue(!!user.organization);
  const mine = (data?.encounters ?? []).filter(
    (c) => c.clinician.id === user.id && ['waiting', 'ready', 'in_consult'].includes(c.status),
  );
  const start = useAction((c: QueueCard) => api.post(`/encounters/${c.id}/start`), {
    invalidate: [['queue']],
    onSuccess: (_, c) => navigate(`/consult/${c.id}`),
  });
  if (!mine.length) return null;
  const busy = mine.some((c) => c.status === 'in_consult');
  return (
    <section className="section" style={{ paddingBottom: 8 }}>
      <div className="section-head">
        <h2>In the clinic now</h2>
        <span className="small muted">Urgent first, then by token</span>
      </div>
      <QueueList cards={mine} empty="">
        {(c) => (
          <InClinicRow
            key={c.id}
            card={c}
            onOpen={() => navigate(`/patients/${c.patient.id}`)}
            action={
              c.status === 'in_consult' ? (
                <Link to={`/consult/${c.id}`} className="btn btn-primary btn-sm">
                  Continue
                </Link>
              ) : (
                <Button
                  size="sm"
                  variant={!busy && c === mine[0] ? 'primary' : 'default'}
                  disabled={busy}
                  busy={start.isPending && start.variables?.id === c.id}
                  onClick={() => start.mutate(c)}
                >
                  Start
                </Button>
              )
            }
          />
        )}
      </QueueList>
    </section>
  );
}

function QueueRow({
  card,
  selected,
  onSelect,
  dividerBefore,
}: {
  card: PatientCard;
  selected: boolean;
  onSelect: () => void;
  dividerBefore: boolean;
}) {
  const { patient, progress, next_visit, reasons } = card;
  const lead = reasons[0];
  const clash = progress.conflicts > 0 || lead?.kind === 'flagged';
  const visit = next_visit ? when(next_visit.starts_at) : null;
  const sameDay = visit?.startsWith('Today ');
  return (
    <li>
      {dividerBefore ? (
        <div className="label muted" style={{ padding: '22px 0 8px' }}>
          All clear
        </div>
      ) : null}
      <button
        type="button"
        id={`q-${patient.id}`}
        className="queue-row"
        aria-current={selected || undefined}
        onClick={onSelect}
      >
        <span style={{ minWidth: 0 }}>
          <span className="queue-name">
            {patient.name}
            {patient.age !== null ? <span className="muted"> {patient.age}</span> : null}
          </span>
          <span className="muted small truncate">{progress.intake_reason ?? 'No visit details yet'}</span>
        </span>
        <span className={cx('queue-time', !sameDay && 'queue-later')}>
          {visit ? (sameDay ? visit.replace('Today ', '') : visit) : '—'}
        </span>
        <Staff steps={progress.steps} />
        <span className={cx('queue-why', clash && 'clash', !lead && 'muted')}>
          {lead ? (lead.kind === 'message' ? 'Question waiting for you' : lead.text) : 'Nothing waiting'}
        </span>
      </button>
    </li>
  );
}

function SelectedBrief({ card }: { card: PatientCard }) {
  const brief = useBrief(card.patient.id);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div>
        <Link
          to={`/patients/${card.patient.id}`}
          className="patient-name"
          style={{ fontSize: '2.25rem', textDecoration: 'none' }}
        >
          {card.patient.name}
        </Link>
        <div className="patient-meta small">
          {card.patient.age !== null ? (
            <span>
              {card.patient.age}
              {card.patient.sex ? ` · ${card.patient.sex[0].toUpperCase()}` : ''}
            </span>
          ) : null}
          {card.next_visit ? (
            <span>
              {when(card.next_visit.starts_at)} ·{' '}
              {card.next_visit.mode === 'video'
                ? 'Video'
                : card.next_visit.location.split('·')[1]?.trim() || 'In person'}
            </span>
          ) : (
            <span>No visit booked</span>
          )}
        </div>
      </div>
      {card.reasons
        .filter((r) => r.kind === 'message')
        .map((r) => (
          <Link
            key={r.conversation_id}
            to={`/messages/${r.conversation_id}`}
            className="notice"
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            <i className="mark fill-you" aria-hidden="true" />
            <span className="small">
              <b>Waiting for your reply.</b> {r.text.replace(/^Asked: /, '')}
            </span>
          </Link>
        ))}
      {brief.isPending ? <Skeleton lines={6} /> : <BriefPreview pid={card.patient.id} state={brief.data} />}
    </div>
  );
}
