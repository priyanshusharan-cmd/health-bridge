import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Check, ErrorState, Field, Input, PageHead, Segmented, Skeleton, Textarea } from '../../components/ui';
import { api, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago } from '../../lib/format';
import { ME } from '../../lib/auth';
import { useAction } from '../../lib/queries';
import type { ClinicProfile, StaffRole } from '../../lib/types';
import { ROLE } from './StaffPage';

export function ClinicDetails() {
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['clinic'],
    queryFn: () => api.get<ClinicProfile>('/clinic'),
  });
  return (
    <div className="stack-lg" style={{ maxWidth: 760 }}>
      <PageHead title="Clinic details" sub="Printed at the top of visit summaries and invoices." />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} /> : null}
      {data ? <DetailsForm key={data.id} clinic={data} /> : null}
      <Activity />
    </div>
  );
}

function DetailsForm({ clinic }: { clinic: ClinicProfile }) {
  const [form, setForm] = useState({
    name: clinic.name,
    city: clinic.city,
    address: clinic.address,
    phone: clinic.phone,
    registration_no: clinic.registration_no,
    departments: clinic.departments.join('\n'),
    require_two_step: !!clinic.require_two_step,
  });
  const { is_demo } = useUser();
  const save = useAction(() => api.put('/clinic', { ...form, departments: form.departments.split('\n') }), {
    success: 'Clinic details saved',
    invalidate: [['clinic'], ME],
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <form
      className="form-grid"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="form-row">
        <Field label="Name" error={fieldError(save.error, 'name')}>
          <Input value={form.name} onChange={set('name')} />
        </Field>
        <Field label="City">
          <Input value={form.city} onChange={set('city')} />
        </Field>
      </div>
      <Field label="Address">
        <Input value={form.address} onChange={set('address')} />
      </Field>
      <div className="form-row">
        <Field label="Phone">
          <Input value={form.phone} onChange={set('phone')} />
        </Field>
        <Field label="Registration number" hint="Appears on prescriptions, invoices and receipts.">
          <Input value={form.registration_no} onChange={set('registration_no')} />
        </Field>
      </div>
      <Field label="Departments" hint="Enter one per line.">
        <Textarea
          rows={Math.max(4, form.departments.split('\n').length + 1)}
          value={form.departments}
          onChange={set('departments')}
        />
      </Field>
      <div className="stack" style={{ gap: 4 }}>
        <Check
          label="Require two-step sign-in for all staff"
          checked={form.require_two_step}
          disabled={is_demo}
          onChange={(e) => setForm((f) => ({ ...f, require_two_step: e.target.checked }))}
        />
        <p className="small muted">
          {is_demo
            ? 'Unavailable in the demo clinic, where accounts are shared. It is on by default for new clinics.'
            : 'Staff who have not set it up are asked to do so at their next sign-in.'}
        </p>
      </div>
      <div className="form-actions">
        <Button type="submit" variant="primary" busy={save.isPending}>
          Save details
        </Button>
      </div>
    </form>
  );
}

function Activity() {
  const [view, setView] = useState<'views' | 'changes'>('views');
  const { data, isPending } = useQuery({
    queryKey: ['clinic', 'activity'],
    queryFn: () =>
      api.get<{
        changes: { id: string; actor: { name: string }; action: string; detail: string; at: string }[];
        views: {
          id: string;
          user: { name: string; role: StaffRole };
          patient_name: string;
          what: string;
          at: string;
        }[];
      }>('/clinic/activity'),
  });
  return (
    <section className="section">
      <div className="section-head">
        <h2>Activity</h2>
        <Segmented
          label="Show"
          value={view}
          onChange={setView}
          options={[
            { value: 'views', label: 'Records opened' },
            { value: 'changes', label: 'Clinic changes' },
          ]}
        />
      </div>
      {isPending ? <Skeleton lines={4} /> : null}
      <ul className="list small">
        {view === 'views'
          ? (data?.views ?? []).map((v) => (
              <li key={v.id} className="spread" style={{ padding: '8px 0' }}>
                <span>
                  <b>{v.user.name}</b> <span className="muted">({ROLE[v.user.role]?.label})</span> opened{' '}
                  {v.patient_name}’s {v.what}
                </span>
                <span className="muted">{ago(v.at)}</span>
              </li>
            ))
          : (data?.changes ?? []).map((c) => (
              <li key={c.id} className="spread" style={{ padding: '8px 0' }}>
                <span>
                  <b>{c.action}</b> {c.detail} <span className="muted">by {c.actor.name}</span>
                </span>
                <span className="muted">{ago(c.at)}</span>
              </li>
            ))}
      </ul>
      {data && !data[view].length ? <p className="muted small">Nothing yet.</p> : null}
    </section>
  );
}
