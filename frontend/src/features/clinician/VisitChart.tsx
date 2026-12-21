import { Link } from 'react-router';
import { day } from '../../lib/format';
import { useAllergies, useBrief, useEncounters, useMedications } from '../../lib/queries';
import type { Encounter } from '../../lib/types';
import { kindLabel, readingText } from '../shared/vitals';

export function Chart({ visit }: { visit: Encounter }) {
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
