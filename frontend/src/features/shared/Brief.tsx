import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  Check,
  Empty,
  ErrorState,
  Field,
  Mark,
  Notice,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day, plural } from '../../lib/format';
import { keys, useAction, useBrief } from '../../lib/queries';
import type { Brief, BriefFlag, BriefItem, BriefState, Citation, Role } from '../../lib/types';

const ATTRIBUTION: Record<BriefItem['attribution'], string> = {
  patient_reported: 'Patient reported',
  clinician_verified: 'Confirmed by clinician',
  document: 'From a document',
  measured: 'Logged reading',
};

export function citationHref(c: Citation, pid: string, role: Role): string {
  const base = role === 'clinician' ? `/patients/${pid}` : '';
  switch (c.source_type) {
    case 'record':
      return `${base}/records/${c.source_id}?q=${encodeURIComponent(c.quote.slice(0, 160))}`;
    case 'intake':
      return role === 'clinician' ? `/patients/${pid}` : '/visit';
    default:
      return `${base}/health`;
  }
}

function SourceNote({ c, pid }: { c: Citation; pid: string }) {
  const user = useUser();
  return (
    <Link to={citationHref(c, pid, user.role)} className="source" style={{ textDecoration: 'none' }}>
      <b>{c.title}</b>
      {c.page && c.source_type === 'record'
        ? `page ${c.page}`
        : c.source_type === 'intake'
          ? 'in their words'
          : c.source_type === 'record'
            ? 'open source'
            : 'list'}
    </Link>
  );
}

function Quotes({ citations, pid }: { citations: Citation[]; pid: string }) {
  const user = useUser();
  return (
    <div className="quotes">
      {citations.map((c, i) => (
        <Link
          key={`${c.source_id}-${i}`}
          to={citationHref(c, pid, user.role)}
          className="quote"
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          <q dir="auto">{c.quote}</q>
          <span className="xs muted">{c.title}</span>
        </Link>
      ))}
    </div>
  );
}

function statusTag(brief: Brief) {
  switch (brief.status) {
    case 'approved':
      return <Tag tone="solid">Approved</Tag>;
    case 'flagged':
      return <Tag tone="clash">Flagged</Tag>;
    case 'outdated':
      return <Tag>Out of date</Tag>;
    default:
      return <Tag tone="ink">Waiting for review</Tag>;
  }
}

function usePrepare(pid: string, onDone?: (b: Brief) => void) {
  return useAction(
    (record_ids?: string[] | void) => api.post<Brief>(`/patients/${pid}/brief`, record_ids ? { record_ids } : {}),
    {
      success: 'Brief prepared from the latest information',
      invalidate: [keys.area(pid, 'brief'), keys.area(pid, 'overview'), keys.today],
      onSuccess: (b) => onDone?.(b),
    },
  );
}

/** Compact brief used on Today: conflicts first, then the reason, then what to check. */
export function BriefPreview({ pid, state }: { pid: string; state: BriefState | undefined }) {
  const prepare = usePrepare(pid);
  const brief = state?.brief;
  if (!brief) {
    return (
      <Empty
        title="No brief yet"
        action={
          <Button variant="primary" busy={prepare.isPending} onClick={() => prepare.mutate()}>
            Prepare brief
          </Button>
        }
      >
        A brief gathers the patient’s visit details, medicines, allergies and records into one page, each line linked to
        its source.
      </Empty>
    );
  }
  const conflicts = brief.flags.filter((f) => f.kind === 'conflict');
  const others = brief.flags.filter((f) => f.kind !== 'conflict');
  const reason = brief.sections.find((s) => s.key === 'reason')?.items[0];
  const firstRecord = brief.sections.find((s) => s.key === 'records')?.items[0];
  const meds = brief.sections.find((s) => s.key === 'medications')?.items ?? [];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="spread">
        <span className="small muted">
          Brief v{brief.version} · {plural(brief.sources.length, 'source')} · {ago(brief.created_at)}
        </span>
        {statusTag(brief)}
      </div>
      {brief.status === 'outdated' ? (
        <Notice
          title="New information since this brief"
          action={
            <Button size="sm" busy={prepare.isPending} onClick={() => prepare.mutate()}>
              Prepare a new brief
            </Button>
          }
        >
          {brief.outdated_reason ?? 'Something it relied on changed.'}
        </Notice>
      ) : null}
      {conflicts.map((f) => (
        <div key={f.id} className="conflict-box">
          <span className="label">
            <Mark fill="fill-clash" /> {f.title}
          </span>
          <Quotes citations={f.citations} pid={pid} />
        </div>
      ))}
      {reason ? (
        <div className="shoulder" style={{ paddingTop: 0 }}>
          <div>
            <div className="label muted" style={{ marginBottom: 4 }}>
              Reason for visit
            </div>
            <p dir="auto">“{reason.text}”</p>
          </div>
          {reason.citations[0] ? <SourceNote c={reason.citations[0]} pid={pid} /> : null}
        </div>
      ) : null}
      {firstRecord ? (
        <div className="shoulder">
          <div>
            <div className="label muted" style={{ marginBottom: 4 }}>
              From the records
            </div>
            <p className="clamp-2" dir="auto">
              {firstRecord.text}
            </p>
          </div>
          <SourceNote c={firstRecord.citations[0]} pid={pid} />
        </div>
      ) : null}
      {meds.length ? (
        <div className="shoulder">
          <div>
            <div className="label muted" style={{ marginBottom: 4 }}>
              Medications
            </div>
            {meds.slice(0, 3).map((m) => (
              <p key={m.text}>
                {m.text}{' '}
                {m.attribution === 'patient_reported' ? <span className="xs muted">· not yet confirmed</span> : null}
              </p>
            ))}
          </div>
          <SourceNote c={meds[0].citations[0]} pid={pid} />
        </div>
      ) : null}
      {others.length ? (
        <p className="small muted">
          Also to check:{' '}
          {others
            .slice(0, 3)
            .map((f) => f.title.toLowerCase())
            .join('; ')}
          {others.length > 3 ? `; and ${others.length - 3} more` : ''}.
        </p>
      ) : null}
      <div className="cluster">
        <Link to={`/patients/${pid}/brief`} className="btn btn-primary">
          {brief.status === 'pending' ? 'Review brief' : 'Open brief'}
        </Link>
        <Link to={`/patients/${pid}`} className="btn">
          Patient record
        </Link>
      </div>
    </div>
  );
}

/** The full brief with review. Clinicians review; patients see what their clinician will see. */
export function BriefPage({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending, error, refetch } = useBrief(pid);
  const prepare = usePrepare(pid);
  if (isPending) return <Skeleton lines={10} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const brief = data?.brief;
  if (!brief) {
    return (
      <Empty
        title="No brief yet"
        action={
          <Button variant="primary" busy={prepare.isPending} onClick={() => prepare.mutate()}>
            Prepare brief
          </Button>
        }
      >
        {user.role === 'clinician'
          ? 'Prepare one once the patient has shared visit details or records. Every line will link back to where it came from.'
          : 'Your clinician prepares a brief from your visit details, medicines and records before you meet.'}
      </Empty>
    );
  }
  const stale = brief.status === 'outdated' || brief.source_revision !== data.source_revision;
  return (
    <div className="stack-lg" style={{ gap: 0 }}>
      <div className="spread" style={{ paddingBottom: 16, flexWrap: 'wrap' }}>
        <div className="cluster">
          {statusTag(brief)}
          <span className="small muted">
            Version {brief.version} · prepared {ago(brief.created_at)} by {brief.created_by.name} ·{' '}
            {plural(brief.sources.length, 'source')}
            {brief.engine.mode !== 'extractive' ? ` · evidence chosen by ${brief.engine.model}` : ''}
          </span>
        </div>
        <Button size="sm" busy={prepare.isPending} onClick={() => prepare.mutate()}>
          {stale ? 'Prepare a new brief' : 'Prepare again'}
        </Button>
      </div>
      {stale ? (
        <div style={{ paddingBottom: 20 }}>
          <Notice title="This brief is out of date">
            {brief.outdated_reason ?? 'The record changed after it was prepared.'} Prepare a new one before reviewing.
          </Notice>
        </div>
      ) : null}
      <ReviewableBrief brief={brief} pid={pid} stale={stale} />
      {data.history.length ? (
        <section className="brief-section">
          <h3>Earlier briefs</h3>
          <ul className="list">
            {data.history.map((h) => (
              <li key={h.id} className="spread small" style={{ padding: '8px 0' }}>
                <span>
                  Version {h.version} · {day(h.created_at)} · {h.created_by.name}
                </span>
                <span className="muted">{h.reviewed_by ? `${h.status} by ${h.reviewed_by.name}` : h.status}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function FlagRow({
  flag,
  pid,
  confirmable,
  confirmed,
  onToggle,
}: {
  flag: BriefFlag;
  pid: string;
  confirmable: boolean;
  confirmed: boolean;
  onToggle: () => void;
}) {
  const fill =
    flag.kind === 'conflict'
      ? 'fill-clash'
      : flag.kind === 'missing'
        ? 'fill-none'
        : flag.kind === 'unverified'
          ? 'fill-wait'
          : 'fill-stale';
  return (
    <div className="flag">
      <Mark fill={fill} />
      <div style={{ minWidth: 0 }}>
        <div className={cx('strong', flag.kind === 'conflict' && 'clash-text')}>{flag.title}</div>
        <p className="small muted">{flag.detail}</p>
        {flag.citations.length && flag.kind !== 'extraction' ? (
          <Quotes citations={flag.citations.slice(0, 6)} pid={pid} />
        ) : null}
        {flag.kind === 'extraction' && flag.citations[0] ? <SourceNote c={flag.citations[0]} pid={pid} /> : null}
      </div>
      {confirmable ? (
        <div className="flag-check">
          <Check label="Confirmed" checked={confirmed} onChange={onToggle} />
        </div>
      ) : (
        <span />
      )}
    </div>
  );
}

function ReviewableBrief({ brief, pid, stale }: { brief: Brief; pid: string; stale: boolean }) {
  const user = useUser();
  const navigate = useNavigate();
  const [confirmed, setConfirmed] = useState<string[]>(brief.reviews.at(-1)?.confirmed_flags ?? []);
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState('');
  const isClinician = user.role === 'clinician';
  const review = useAction(
    (outcome: 'approved' | 'flagged') =>
      api.post<{ conversation_id: string | null }>(`/briefs/${brief.id}/review`, {
        outcome,
        note,
        source_revision: brief.source_revision,
        confirmed_flags: confirmed,
        ask_patient: ask,
      }),
    {
      success: (_, outcome) => (outcome === 'approved' ? 'Brief approved' : 'Brief flagged'),
      invalidate: [keys.area(pid, 'brief'), keys.area(pid, 'overview'), keys.today, ['inbox']],
      onSuccess: (r, outcome) => {
        setNote('');
        setAsk('');
        if (outcome === 'approved') navigate(`/patients/${pid}/care-plan?compose=1`);
        else if (r.conversation_id) navigate(`/messages/${r.conversation_id}`);
      },
      quietError: true,
    },
  );
  const conflicts = brief.flags.filter((f) => f.kind === 'conflict');
  const unconfirmed = conflicts.filter((f) => !confirmed.includes(f.id));
  const toggle = (id: string) => setConfirmed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <>
      {brief.flags.length ? (
        <section className="brief-section" aria-label="To check">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h3>To check · {brief.flags.length}</h3>
            {isClinician && conflicts.length ? (
              <span className="small muted">Confirm each conflict with the patient before approving.</span>
            ) : null}
          </div>
          {brief.flags.map((f) => (
            <FlagRow
              key={f.id}
              flag={f}
              pid={pid}
              confirmable={isClinician && f.kind === 'conflict' && !stale}
              confirmed={confirmed.includes(f.id)}
              onToggle={() => toggle(f.id)}
            />
          ))}
        </section>
      ) : null}
      {brief.sections.map((section) => (
        <section key={section.key} className="brief-section">
          <h3>{section.label}</h3>
          {section.items.length === 0 ? <p className="small muted">{emptyText(section.key)}</p> : null}
          {section.items.map((item, i) => (
            <div key={i} className="shoulder">
              <div>
                {section.key === 'records' && item.record_kind ? (
                  <div className="xs muted" style={{ marginBottom: 2 }}>
                    {item.record_kind}
                    {item.record_date ? ` · ${day(item.record_date)}` : ''}
                  </div>
                ) : null}
                <p className="brief-item prose" dir="auto">
                  {section.key === 'reason' || section.key === 'questions' ? `“${item.text}”` : item.text}
                </p>
                {section.key === 'medications' || section.key === 'allergies' ? (
                  <span className="attr">{ATTRIBUTION[item.attribution]}</span>
                ) : null}
              </div>
              {item.citations[0] ? <SourceNote c={item.citations[0]} pid={pid} /> : <span />}
            </div>
          ))}
        </section>
      ))}
      <section className="brief-section small muted">
        <p>
          Included {brief.coverage.records_included} of {plural(brief.coverage.records_available, 'record')}.
          {brief.coverage.shortened.length
            ? ` Long documents were sampled from beginning, middle and end: ${brief.coverage.shortened.map((s) => s.title).join(', ')}.`
            : ''}
          {brief.coverage.excluded.length
            ? ` Not included: ${brief.coverage.excluded.map((s) => s.title).join(', ')}.`
            : ''}{' '}
          Every line is quoted from its source. The brief contains no automated diagnosis or summary.
        </p>
      </section>
      {brief.reviews.length ? (
        <section className="brief-section">
          <h3>Review history</h3>
          {brief.reviews.map((r, i) => (
            <div key={i} className="small" style={{ padding: '6px 0' }}>
              <b>{r.outcome === 'approved' ? 'Approved' : 'Flagged'}</b> by {r.reviewer.name}, {ago(r.at)}
              {r.note ? <span className="muted"> — {r.note}</span> : null}
            </div>
          ))}
        </section>
      ) : null}
      {isClinician && !stale && brief.status !== 'approved' ? (
        <div className="review-bar review-form">
          <div className="form-grid" style={{ gap: 12 }}>
            {review.error && !fieldError(review.error, 'note') ? (
              <div className="form-error">{errorMessage(review.error)}</div>
            ) : null}
            <div className="form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              <Field
                label="Review note"
                error={fieldError(review.error, 'note')}
                hint="Saved with the brief. Not shared with the patient."
              >
                <Textarea
                  rows={2}
                  style={{ minHeight: 64 }}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Confirmed penicillin allergy by phone."
                />
              </Field>
              <Field label="Ask the patient (optional)" hint="Sent as a message when you flag the brief.">
                <Textarea
                  rows={2}
                  style={{ minHeight: 64 }}
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                  placeholder="Do you remember which antibiotic caused the rash?"
                />
              </Field>
            </div>
            <div className="form-actions">
              <Button
                variant="primary"
                busy={review.isPending && review.variables === 'approved'}
                disabled={review.isPending || unconfirmed.length > 0}
                onClick={() => review.mutate('approved')}
              >
                Approve brief
              </Button>
              <Button
                busy={review.isPending && review.variables === 'flagged'}
                disabled={review.isPending}
                onClick={() => review.mutate('flagged')}
              >
                Flag{ask.trim() ? ' and ask' : ''}
              </Button>
              {unconfirmed.length ? (
                <span className="small clash-text">
                  Confirm {plural(unconfirmed.length, 'conflict')} above to approve.
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function emptyText(key: string): string {
  switch (key) {
    case 'reason':
      return 'The patient has not described the reason for the visit.';
    case 'questions':
      return 'No questions listed.';
    case 'medications':
      return 'No current medications listed.';
    case 'allergies':
      return 'No allergies listed.';
    case 'readings':
      return 'No readings logged.';
    default:
      return 'No records included.';
  }
}
