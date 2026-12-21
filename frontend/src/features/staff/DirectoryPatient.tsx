import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { Button, ErrorState, Input, PageHead, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { day, person, rupees, when } from '../../lib/format';
import { keys, useAction, useAppointments, usePatientInvoices } from '../../lib/queries';
import type { PatientIdentity } from '../../lib/types';
import { useNow } from '../../lib/useNow';
import { BookingDialog } from '../patient/BookingDialog';
import { invoiceTag } from '../shared/Documents';
import { CheckInDialog } from './CheckInDialog';
import { PatientForm } from './PatientForm';
import { NewInvoice } from './NewInvoice';
import { REFRESH } from './refresh';

export function DirectoryPatient() {
  const { pid = '' } = useParams();
  const user = useUser();
  const desk = user.permissions.includes('desk');
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['directory', 'one', pid],
    queryFn: () =>
      api.get<
        PatientIdentity & {
          visits: { id: string; day: string; token: number; status: string; clinician: { name: string } }[];
        }
      >(`/directory/${pid}`),
  });
  const [open, setOpen] = useState<'edit' | 'book' | 'checkin' | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const invite = useAction(() => api.post<{ url: string; emailed: boolean }>(`/directory/${pid}/invite`), {
    onSuccess: (r) => setLink(r.url),
  });
  if (isPending) return <Skeleton lines={7} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  return (
    <div className="stack-lg">
      <div>
        <Link to="/directory" className="small">
          ← Patients
        </Link>
        <div style={{ marginTop: 10 }}>
          <PageHead
            title={data.name}
            tab="Patient"
            sub={[person(data), data.mrn, data.phone].filter(Boolean).join(' · ')}
            actions={
              desk ? (
                <>
                  <Button onClick={() => setOpen('edit')}>Edit details</Button>
                  <Button onClick={() => setOpen('book')}>Book a visit</Button>
                  <Button variant="primary" onClick={() => setOpen('checkin')}>
                    Check in
                  </Button>
                </>
              ) : undefined
            }
          />
        </div>
      </div>
      <div className="cols cols-2">
        <div className="stack-lg">
          {desk ? <DeskBookings pid={pid} /> : null}
          {desk ? <DeskInvoices pid={pid} /> : null}
          <section>
            <div className="section-head">
              <h2>Visits here</h2>
            </div>
            {data.visits.length ? (
              <ul className="list small">
                {data.visits.map((v) => (
                  <li key={v.id} className="spread" style={{ padding: '8px 0' }}>
                    <span className="num">{day(v.day, { year: true })}</span>
                    <span>{v.clinician.name}</span>
                    <span className="muted">
                      {v.status === 'completed' ? 'Seen' : v.status === 'left' ? 'Left' : `Token ${v.token}, here now`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No visits yet.</p>
            )}
          </section>
        </div>
        <aside className="stack-lg">
          <section>
            <div className="section-head">
              <h2>Contact</h2>
            </div>
            <dl className="kv small">
              <dt>Phone</dt>
              <dd className="num">{data.phone || '—'}</dd>
              <dt>Email</dt>
              <dd>{data.email || '—'}</dd>
              <dt>Born</dt>
              <dd>{data.date_of_birth ? day(data.date_of_birth, { year: true }) : '—'}</dd>
              <dt>Address</dt>
              <dd>{data.address || '—'}</dd>
              <dt>Emergency</dt>
              <dd>{data.emergency_contact || '—'}</dd>
            </dl>
          </section>
          {desk ? (
            <section>
              <div className="section-head">
                <h2>Patient login</h2>
              </div>
              {data.has_login ? (
                <p className="small muted">They sign in with {data.email}.</p>
              ) : link ? (
                <div className="stack">
                  <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Login link" />
                  <div>
                    <Button
                      size="sm"
                      onClick={() =>
                        navigator.clipboard.writeText(link).then(
                          () => toast.success('Link copied'),
                          () => toast.error('Select the link and copy it'),
                        )
                      }
                    >
                      Copy link
                    </Button>
                  </div>
                  <p className="xs muted">
                    Works once, for {data.email}, for 7 days.{' '}
                    {invite.data?.emailed
                      ? 'An email is on its way.'
                      : 'Email is not set up, so please share the link directly.'}
                  </p>
                </div>
              ) : user.is_demo ? (
                <p className="small muted">
                  This patient has no login. Login links are unavailable in the demo clinic, because anyone can open it.
                </p>
              ) : (
                <div className="stack">
                  <p className="small muted">
                    This patient has no login yet. A link lets them see their own record, bills and token.
                  </p>
                  <div>
                    <Button size="sm" busy={invite.isPending} onClick={() => invite.mutate()}>
                      Create login link
                    </Button>
                  </div>
                </div>
              )}
            </section>
          ) : null}
          <p className="small muted">Medical notes are not shown here. Only the patient’s doctors can open them.</p>
        </aside>
      </div>
      {open === 'edit' ? (
        <PatientForm patient={data} onClose={() => setOpen(null)} onSaved={() => setOpen(null)} />
      ) : null}
      {open === 'book' ? <BookingDialog pid={pid} who={data.name} onClose={() => setOpen(null)} /> : null}
      {open === 'checkin' ? <CheckInDialog patient={data} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function DeskBookings({ pid }: { pid: string }) {
  const { data } = useAppointments(pid);
  const cancel = useAction(
    (id: string) => api.post(`/appointments/${id}/cancel`, { reason: 'Cancelled at the front desk' }),
    { success: 'Visit cancelled', invalidate: [keys.patient(pid), ...REFRESH, ['slots']] },
  );
  const now = useNow();
  const next = (data?.appointments ?? []).filter((a) => a.status === 'booked' && Date.parse(a.ends_at) > now);
  return (
    <section>
      <div className="section-head">
        <h2>Booked</h2>
      </div>
      {next.length ? (
        <ul className="list">
          {next.map((a) => (
            <li key={a.id} className="spread" style={{ padding: '10px 0' }}>
              <span>
                <b className="num">{when(a.starts_at)}</b> <span className="muted">{a.clinician?.name}</span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => cancel.mutate(a.id)}>
                Cancel
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Nothing booked.</p>
      )}
    </section>
  );
}

function DeskInvoices({ pid }: { pid: string }) {
  const { data } = usePatientInvoices(pid);
  const [adding, setAdding] = useState(false);
  return (
    <section>
      <div className="section-head">
        <h2>Invoices</h2>
        <Button size="sm" onClick={() => setAdding(true)}>
          New invoice
        </Button>
      </div>
      {data?.length ? (
        <ul className="list">
          {data.map((i) => (
            <li key={i.id}>
              <Link to={`/billing/${i.id}`} className="row-link spread" style={{ paddingBlock: 10 }}>
                <span>
                  <span className="num">{i.number}</span>{' '}
                  <span className="small muted">{i.items.map((x) => x.name).join(', ')}</span>
                </span>
                <span className="cluster num" style={{ flexWrap: 'nowrap' }}>
                  {rupees(i.balance || i.total)} {invoiceTag(i)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No invoices.</p>
      )}
      {adding ? <NewInvoice pid={pid} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}
