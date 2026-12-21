import { Link, NavLink, Route, Routes, useParams } from 'react-router';
import { Avatar, ErrorState, Notice, Skeleton, Staff } from '../../components/ui';
import { API } from '../../lib/api';
import { SEX, ago, day, when } from '../../lib/format';
import { useActivity, useEncounters, useIntake, useOverview } from '../../lib/queries';
import type { Overview as OverviewData } from '../../lib/types';
import { BriefPage } from '../shared/Brief';
import { CarePlanPage } from '../shared/CarePlan';
import { VisitList } from '../shared/Documents';
import { HealthPage } from '../shared/Health';
import { STEP_LABEL } from '../shared/progress';
import { kindLabel, readingText } from '../shared/vitals';
import { PatientMessages } from '../shared/Messages';
import { RecordViewer } from '../shared/RecordViewer';
import { RecordsMini, RecordsPage } from '../shared/Records';

export function PatientWorkspace() {
  const { pid = '' } = useParams();
  const { data, isPending, error, refetch } = useOverview(pid);
  if (isPending) return <Skeleton lines={8} height={22} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!data) return null;
  const { patient, card, counts } = data;
  const tabs: [string, string, number | undefined][] = [
    ['', 'Overview', undefined],
    ['brief', 'Brief', card.progress.brief_status === 'pending' ? 1 : undefined],
    ['visits', 'Visits', undefined],
    ['records', 'Records', undefined],
    ['health', 'Health', undefined],
    ['care-plan', 'Care plan', undefined],
    ['messages', 'Messages', counts.unread_messages || undefined],
    ['activity', 'Activity', undefined],
  ];
  return (
    <div>
      <header className="patient-head">
        <div style={{ minWidth: 0 }}>
          <Link to="/patients" className="small">
            ← Patients
          </Link>
          <h1 className="patient-name" style={{ marginTop: 10 }}>
            {patient.name}
          </h1>
          <div className="patient-meta small">
            {patient.age !== null ? (
              <span>
                {patient.age} years{patient.sex && SEX[patient.sex] ? ` · ${SEX[patient.sex]}` : ''}
              </span>
            ) : null}
            {patient.phone ? <a href={`tel:${patient.phone.replace(/\s/g, '')}`}>{patient.phone}</a> : null}
            <span>{patient.email}</span>
            {card.next_visit ? <span>Next visit {when(card.next_visit.starts_at)}</span> : <span>No visit booked</span>}
            {patient.online ? <span>Online now</span> : null}
          </div>
        </div>
        <div className="patient-steps" aria-label="Visit progress">
          {card.progress.steps.map((s) => (
            <span key={s.key} className="label muted">
              {STEP_LABEL[s.key]}
            </span>
          ))}
          <span style={{ gridColumn: '1 / -1' }}>
            <Staff steps={card.progress.steps} size="lg" />
          </span>
        </div>
      </header>
      <nav className="tabs" aria-label="Patient sections">
        {tabs.map(([to, label, count]) => (
          <NavLink key={label} to={to ? `/patients/${pid}/${to}` : `/patients/${pid}`} end={!to}>
            {label}
            {count ? <span className="count">{count}</span> : null}
          </NavLink>
        ))}
      </nav>
      <div style={{ paddingTop: 'var(--s-6)' }}>
        <Routes>
          <Route index element={<PatientOverview data={data} />} />
          <Route path="brief" element={<BriefPage pid={pid} />} />
          <Route path="visits" element={<PatientVisits pid={pid} />} />
          <Route path="records" element={<RecordsPage pid={pid} />} />
          <Route path="records/:rid" element={<RecordRoute pid={pid} />} />
          <Route path="health" element={<HealthPage pid={pid} />} />
          <Route path="care-plan" element={<CarePlanPage pid={pid} />} />
          <Route path="messages" element={<PatientMessages pid={pid} />} />
          <Route path="activity" element={<Activity pid={pid} />} />
        </Routes>
      </div>
    </div>
  );
}

function PatientVisits({ pid }: { pid: string }) {
  const { data, isPending, error } = useEncounters(pid);
  if (isPending) return <Skeleton lines={4} />;
  if (error) return <ErrorState error={error} />;
  return data.length ? (
    <VisitList rows={data} to={(id) => `/consult/${id}`} />
  ) : (
    <p className="muted">No visits at this clinic yet.</p>
  );
}

function RecordRoute({ pid }: { pid: string }) {
  const { rid = '' } = useParams();
  return <RecordViewer pid={pid} rid={rid} />;
}

function PatientOverview({ data }: { data: OverviewData }) {
  const { patient, card, care_team, open_tasks, latest_vitals, counts } = data;
  const intake = useIntake(patient.id);
  const current = intake.data?.current;
  const reasons = card.reasons;
  return (
    <div className="cols cols-2">
      <div className="stack-lg">
        {reasons.length ? (
          <div className="stack" style={{ gap: 10 }}>
            {reasons.map((r, i) => (
              <Notice
                key={i}
                tone={r.kind === 'review' && card.progress.conflicts ? 'clash' : undefined}
                title={r.text}
                action={
                  r.kind === 'review' || r.kind === 'prepare' || r.kind === 'flagged' ? (
                    <Link to={`/patients/${patient.id}/brief`} className="btn btn-sm">
                      Open brief
                    </Link>
                  ) : r.kind === 'message' ? (
                    <Link to={`/messages/${r.conversation_id}`} className="btn btn-sm">
                      Reply
                    </Link>
                  ) : r.kind === 'instructions' ? (
                    <Link to={`/patients/${patient.id}/care-plan?compose=1`} className="btn btn-sm">
                      Write instructions
                    </Link>
                  ) : undefined
                }
              />
            ))}
          </div>
        ) : null}
        <section>
          <div className="section-head">
            <h2>Visit details</h2>
            {current ? <span className="xs muted">Updated {ago(current.updated_at)}</span> : null}
          </div>
          {intake.isPending ? <Skeleton lines={3} /> : null}
          {intake.data && !current ? <p className="muted">The patient has not shared visit details yet.</p> : null}
          {current ? (
            <dl className="stack" style={{ gap: 14 }}>
              <div>
                <dt className="label muted">In their words</dt>
                <dd className="prose" dir="auto" style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>
                  “{current.reason}”
                </dd>
              </div>
              {current.duration ? (
                <div>
                  <dt className="label muted">How long</dt>
                  <dd dir="auto">{current.duration}</dd>
                </div>
              ) : null}
              {current.questions ? (
                <div>
                  <dt className="label muted">Their questions</dt>
                  <dd className="prose" dir="auto">
                    {current.questions}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </section>
        <section>
          <div className="section-head">
            <h2>Recent records · {counts.records}</h2>
            <Link to={`/patients/${patient.id}/records`} className="small">
              All records
            </Link>
          </div>
          <RecordsMini pid={patient.id} />
        </section>
      </div>
      <aside className="stack-lg">
        <section>
          <div className="section-head">
            <h2>Latest readings</h2>
            <Link to={`/patients/${patient.id}/health`} className="small">
              Health
            </Link>
          </div>
          {latest_vitals.length ? (
            <dl className="kv">
              {latest_vitals.map((v) => (
                <div key={v.id} style={{ display: 'contents' }}>
                  <dt>{kindLabel(v.type)}</dt>
                  <dd className="num">
                    <b>{readingText(v)}</b> {v.unit} <span className="xs muted">· {day(v.measured_at)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="small muted">No readings logged.</p>
          )}
          <p className="small muted" style={{ marginTop: 12 }}>
            {counts.medications} medication{counts.medications === 1 ? '' : 's'} · {counts.allergies} allerg
            {counts.allergies === 1 ? 'y' : 'ies'} listed
          </p>
        </section>
        <section>
          <div className="section-head">
            <h2>Open tasks · {data.open_task_count}</h2>
          </div>
          {open_tasks.length ? (
            <ul className="list">
              {open_tasks.map((t) => (
                <li key={t.id} className="small" style={{ padding: '8px 0' }}>
                  {t.title} {t.due_date ? <span className="muted">· due {day(t.due_date)}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">Nothing open.</p>
          )}
        </section>
        <section>
          <div className="section-head">
            <h2>Care team</h2>
          </div>
          <ul className="list">
            {care_team.map((m) => (
              <li key={m.id} className="cluster" style={{ padding: '8px 0' }}>
                <Avatar initials={m.initials} online={m.online} size={30} />
                <span className="small">
                  <b>{m.name}</b>
                  <span className="muted"> · {m.specialty || 'Clinician'}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="cluster">
          <a
            className="btn btn-sm"
            href={`${API}/patients/${patient.id}/export`}
            download={`${patient.name.replace(/\s+/g, '-').toLowerCase()}-healthbridge.json`}
          >
            Export record
          </a>
        </section>
      </aside>
    </div>
  );
}

export function Activity({ pid }: { pid: string }) {
  const { data, isPending, error } = useActivity(pid);
  if (isPending) return <Skeleton lines={6} />;
  if (error) return <ErrorState error={error} />;
  if (!data?.length) return <p className="muted">No activity yet.</p>;
  return (
    <ol className="list" style={{ maxWidth: 820 }}>
      {data.map((a) => (
        <li key={a.id} style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 16, padding: '12px 0' }}>
          <span className="small muted num">
            {day(a.created_at)}
            <span className="xs" style={{ display: 'block' }}>
              {new Date(a.created_at).toLocaleTimeString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
            </span>
          </span>
          <span>
            <span className="strong">{a.action}</span>
            {a.detail ? <span className="muted"> · {a.detail}</span> : null}
            <span className="xs muted" style={{ display: 'block' }}>
              {a.actor.name}
              {a.actor.role !== 'system' ? ` (${a.actor.role})` : ''}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
