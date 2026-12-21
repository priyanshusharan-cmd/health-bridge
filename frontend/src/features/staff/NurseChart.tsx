import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ErrorState, PageHead, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { person } from '../../lib/format';
import type { PatientIdentity } from '../../lib/types';
import { HealthPage } from '../shared/Health';

/** Medicines, allergies and readings: the part of the record a nurse works with. */
export function NurseChart() {
  const { pid = '' } = useParams();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['directory', 'one', pid],
    queryFn: () => api.get<PatientIdentity>(`/directory/${pid}`),
  });
  if (isPending) return <Skeleton lines={6} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  return (
    <div className="stack-lg">
      <div>
        <Link to="/" className="small">
          ← Measurements
        </Link>
        <div style={{ marginTop: 10 }}>
          <PageHead title={data.name} tab="Patient" sub={[person(data), data.mrn].filter(Boolean).join(' · ')} />
        </div>
      </div>
      <HealthPage pid={pid} />
    </div>
  );
}
