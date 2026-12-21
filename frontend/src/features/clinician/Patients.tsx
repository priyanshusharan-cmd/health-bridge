import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Avatar, Button, Empty, ErrorState, Input, Legend, PageHead, Skeleton, Staff } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { when } from '../../lib/format';
import { usePatients } from '../../lib/queries';
import { InviteDialog } from './Invitations';

export function Patients() {
  const { data, isPending, error, refetch } = usePatients();
  const { is_demo } = useUser();
  const [q, setQ] = useState('');
  const [inviting, setInviting] = useState(false);
  const navigate = useNavigate();
  const rows = useMemo(
    () => (data ?? []).filter((c) => c.patient.name.toLowerCase().includes(q.trim().toLowerCase())),
    [data, q],
  );
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Patients"
        sub={data ? `${data.length} on your care list` : undefined}
        actions={
          <>
            <Legend compact />
            {is_demo ? null : (
              <Button variant="primary" onClick={() => setInviting(true)}>
                Invite patient
              </Button>
            )}
          </>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      <Input
        type="search"
        placeholder="Filter by name"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        style={{ maxWidth: 360 }}
        aria-label="Filter patients"
      />
      {isPending ? <Skeleton lines={6} height={30} /> : null}
      {data && !data.length ? (
        <Empty
          title="Your care list is empty"
          action={
            <Button variant="primary" onClick={() => setInviting(true)}>
              Invite your first patient
            </Button>
          }
        >
          Patients join your list when they accept an email invitation.
        </Empty>
      ) : null}
      {rows.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Patient</th>
              <th>Progress</th>
              <th className="hide-sm">Next visit</th>
              <th className="hide-sm">Needs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr
                key={c.patient.id}
                onClick={() => navigate(`/patients/${c.patient.id}`)}
                style={{ cursor: 'pointer' }}
              >
                <td>
                  <div className="cluster" style={{ flexWrap: 'nowrap' }}>
                    <Avatar initials={c.patient.initials} size={32} />
                    <span>
                      <Link to={`/patients/${c.patient.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                        {c.patient.name}
                      </Link>
                      <span className="xs muted" style={{ display: 'block' }}>
                        {c.patient.age !== null ? `${c.patient.age} years` : 'Age not given'}
                      </span>
                    </span>
                  </div>
                </td>
                <td style={{ verticalAlign: 'middle' }}>
                  <Staff steps={c.progress.steps} size="sm" />
                </td>
                <td className="hide-sm num small">
                  {c.next_visit ? when(c.next_visit.starts_at) : <span className="muted">None booked</span>}
                </td>
                <td className="hide-sm small">
                  {c.reasons[0] ? (
                    <span className={c.progress.conflicts ? 'clash-text' : undefined}>{c.reasons[0].text}</span>
                  ) : (
                    <span className="muted">All clear</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : data?.length ? (
        <p className="muted">No patient matches “{q}”.</p>
      ) : null}
      {inviting ? <InviteDialog onClose={() => setInviting(false)} /> : null}
    </div>
  );
}
