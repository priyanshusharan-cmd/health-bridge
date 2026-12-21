import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, ErrorState, Input, PageHead, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { person, plural } from '../../lib/format';
import type { PatientIdentity } from '../../lib/types';
import { PatientForm } from './PatientForm';

export function useDirectory(q: string) {
  return useQuery({
    queryKey: ['directory', q],
    queryFn: ({ signal }) =>
      api.get<{ total: number; patients: PatientIdentity[] }>(`/directory?q=${encodeURIComponent(q)}`, signal),
    placeholderData: (d) => d,
  });
}

export function Directory() {
  const user = useUser();
  const [q, setQ] = useState('');
  const { data, isPending, error, refetch } = useDirectory(q.trim());
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const desk = user.permissions.includes('desk');
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Patients"
        sub={data ? `${plural(data.total, 'person', 'people')} registered` : undefined}
        actions={
          desk ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              Register patient
            </Button>
          ) : undefined
        }
      />
      <Input
        type="search"
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Name, phone or hospital number"
        aria-label="Find a patient"
        style={{ maxWidth: 420 }}
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} height={24} /> : null}
      {data?.patients.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Patient</th>
              <th className="hide-sm">Number</th>
              <th>Phone</th>
              <th className="hide-sm">Login</th>
            </tr>
          </thead>
          <tbody>
            {data.patients.map((p) => (
              <tr key={p.id} onClick={() => navigate(`/directory/${p.id}`)} style={{ cursor: 'pointer' }}>
                <td>
                  <Link to={`/directory/${p.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                    {p.name}
                  </Link>
                  <span className="xs muted" style={{ display: 'block' }}>
                    {person(p) || 'Age not given'}
                  </span>
                </td>
                <td className="num hide-sm">{p.mrn}</td>
                <td className="num">{p.phone || '—'}</td>
                <td className="hide-sm small muted">{p.has_login ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : data ? (
        <p className="muted">{q ? `No registered patient matches “${q}”.` : 'No patients are registered yet.'}</p>
      ) : null}
      {adding ? (
        <PatientForm initialName={q} onClose={() => setAdding(false)} onSaved={(p) => navigate(`/directory/${p.id}`)} />
      ) : null}
    </div>
  );
}
