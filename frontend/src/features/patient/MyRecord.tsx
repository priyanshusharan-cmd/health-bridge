import { useQuery } from '@tanstack/react-query';
import { type ReactNode } from 'react';
import { useParams } from 'react-router';
import { PageHead, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { when } from '../../lib/format';
import { keys } from '../../lib/queries';
import { CarePlanPage } from '../shared/CarePlan';
import { HealthPage } from '../shared/Health';
import { RecordViewer } from '../shared/RecordViewer';
import { RecordsPage } from '../shared/Records';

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
