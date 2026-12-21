import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Check,
  Dialog,
  Empty,
  ErrorState,
  Field,
  FormError,
  Input,
  PageHead,
  Segmented,
  Select,
  Skeleton,
  Tag,
} from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { day, longDay, person, plural, rupees, time, toPaise, when } from '../../lib/format';
import {
  keys,
  useAction,
  useAppointments,
  useDoctors,
  useInvoice,
  usePatientInvoices,
  useQueue,
  useServices,
} from '../../lib/queries';
import type { Invoice, PatientIdentity, QueueCard, QueueDay } from '../../lib/types';
import { useNow } from '../../lib/useNow';
import { BookingDialog } from '../patient/Pages';
import { InvoicePaper, PrintBar, invoiceTag } from '../shared/Documents';
import { QueueList, QueueRow } from './Queue';

const REFRESH = [['queue'], ['invoices'], ['directory'], ['desk']];

/* ---------- Today at the desk ---------- */

export function Desk() {
  const { data, isPending, error, refetch } = useQueue();
  const doctors = useDoctors();
  const [open, setOpen] = useState<'register' | 'checkin' | null>(null);
  const [arriving, setArriving] = useState<QueueDay['expected'][number] | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<QueueCard | null>(null);
  const [filter, setFilter] = useState('');
  const navigate = useNavigate();
  const cards = (data?.encounters ?? []).filter((c) => !filter || c.clinician.id === filter);
  const active = cards.filter((c) => ['waiting', 'ready', 'in_consult'].includes(c.status));
  const finished = cards.filter((c) => !active.includes(c));
  const action = (c: QueueCard) => {
    const due = c.invoice && c.invoice.balance > 0;
    return (
      <>
        {due ? (
          <Button size="sm" variant="primary" onClick={() => setPaying(c.invoice!.id)}>
            Take {rupees(c.invoice!.balance)}
          </Button>
        ) : c.invoice ? (
          <Link to={`/billing/${c.invoice.id}`} className="small">
            Receipt
          </Link>
        ) : null}
        {c.status === 'waiting' || c.status === 'ready' ? (
          <Button size="sm" variant="ghost" onClick={() => setLeaving(c)}>
            Left
          </Button>
        ) : null}
      </>
    );
  };
  return (
    <div className="stack-lg">
      <PageHead
        title="Front desk"
        sub={
          data
            ? `${longDay(new Date())} · ${plural(active.length, 'person', 'people')} in the clinic · ${data.expected.length} still expected`
            : longDay(new Date())
        }
        actions={
          <>
            <Button onClick={() => setOpen('register')}>Register patient</Button>
            <Button variant="primary" onClick={() => setOpen('checkin')}>
              Check in
            </Button>
          </>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={7} height={36} /> : null}
      {data ? (
        <div className="cols cols-desk">
          <section>
            <div className="section-head">
              <h2>Queue</h2>
              {(doctors.data ?? []).length > 1 ? (
                <Segmented
                  label="Doctor"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: '', label: 'Everyone' },
                    ...(doctors.data ?? []).map((d) => ({ value: d.id, label: d.name.replace(/^Dr\.?\s*/, 'Dr ') })),
                  ]}
                />
              ) : null}
            </div>
            <QueueList cards={active} empty="No patients are waiting.">
              {(c) => (
                <QueueRow
                  key={c.id}
                  card={c}
                  showDoctor={!filter}
                  action={action(c)}
                  onOpen={() => navigate(`/directory/${c.patient.id}`)}
                />
              )}
            </QueueList>
            {finished.length ? (
              <details style={{ marginTop: 20 }}>
                <summary className="label muted" style={{ cursor: 'pointer', padding: '8px 0' }}>
                  {finished.length} finished today
                </summary>
                <QueueList cards={finished} empty="">
                  {(c) => (
                    <QueueRow
                      key={c.id}
                      card={c}
                      showDoctor={!filter}
                      action={action(c)}
                      onOpen={() => navigate(`/directory/${c.patient.id}`)}
                    />
                  )}
                </QueueList>
              </details>
            ) : null}
          </section>
          <aside className="stack-lg">
            <section>
              <div className="section-head">
                <h2>Booked, not here yet</h2>
              </div>
              {data.expected.length ? (
                <ul className="list">
                  {data.expected
                    .filter((e) => !filter || e.clinician_id === filter)
                    .map((e) => (
                      <li key={e.id} className="spread" style={{ padding: '12px 0' }}>
                        <span style={{ minWidth: 0 }}>
                          <span className="strong num">{time(e.starts_at)}</span> {e.patient?.name}
                          <span className="small muted truncate" style={{ display: 'block' }}>
                            {e.clinician_name}
                            {e.reason ? ` · ${e.reason}` : ''}
                          </span>
                        </span>
                        {e.mode === 'video' ? (
                          <Tag>Video</Tag>
                        ) : (
                          <Button size="sm" onClick={() => setArriving(e)}>
                            Arrived
                          </Button>
                        )}
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="muted small">Everyone booked for today has arrived.</p>
              )}
            </section>
            {data.board_url ? (
              <p className="small muted">
                Waiting-room screen:{' '}
                <a href={data.board_url} target="_blank" rel="noreferrer">
                  open the token board
                </a>
                . It shows numbers only.
              </p>
            ) : null}
          </aside>
        </div>
      ) : null}
      {open === 'register' ? (
        <PatientForm
          onClose={() => setOpen(null)}
          onSaved={(p) => {
            setOpen(null);
            navigate(`/directory/${p.id}`);
          }}
        />
      ) : null}
      {open === 'checkin' ? <CheckInDialog onClose={() => setOpen(null)} /> : null}
      {arriving ? (
        <CheckInDialog patient={arriving.patient} booking={arriving} onClose={() => setArriving(null)} />
      ) : null}
      {paying ? <PaymentDialog id={paying} onClose={() => setPaying(null)} /> : null}
      {leaving ? <LeaveDialog card={leaving} onClose={() => setLeaving(null)} /> : null}
    </div>
  );
}

function LeaveDialog({ card, onClose }: { card: QueueCard; onClose: () => void }) {
  const [reason, setReason] = useState('Could not wait');
  const leave = useAction(() => api.post(`/encounters/${card.id}/leave`, { reason }), {
    success: `${card.patient.name} marked as left`,
    invalidate: REFRESH,
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Left before being seen"
      description={`Token ${card.token}, ${card.patient.name}. This closes the visit; the invoice stays open until it is paid or voided.`}
      footer={
        <>
          <Button onClick={onClose}>Still here</Button>
          <Button
            variant="danger"
            busy={leave.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => leave.mutate()}
          >
            Mark as left
          </Button>
        </>
      }
    >
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}

/* ---------- Directory ---------- */

function useDirectory(q: string) {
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

export function PatientForm({
  patient,
  initialName = '',
  onClose,
  onSaved,
}: {
  patient?: PatientIdentity;
  initialName?: string;
  onClose: () => void;
  onSaved: (p: PatientIdentity) => void;
}) {
  const [form, setForm] = useState({
    name: patient?.name ?? (/\d/.test(initialName) ? '' : initialName),
    phone: patient?.phone ?? (/\d{4,}/.test(initialName) ? initialName : ''),
    date_of_birth: patient?.date_of_birth ?? '',
    sex: patient?.sex ?? 'unspecified',
    email: patient?.email ?? '',
    address: patient?.address ?? '',
    emergency_contact: patient?.emergency_contact ?? '',
  });
  const save = useAction(
    (confirm_new: boolean) => {
      const body = { ...form, date_of_birth: form.date_of_birth || null, confirm_new };
      return patient
        ? api.patch<PatientIdentity>(`/directory/${patient.id}`, body)
        : api.post<PatientIdentity>('/directory', body);
    },
    {
      success: (p) => (patient ? 'Details saved' : `${p.name} registered as ${p.mrn}`),
      invalidate: REFRESH,
      onSuccess: onSaved,
      quietError: true,
    },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k: string) => fieldError(save.error, k);
  const duplicate = save.error instanceof ApiError && save.error.code === 'possible_duplicate' ? save.error : null;
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={patient ? 'Edit details' : 'Register patient'}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {duplicate ? (
            <Button busy={save.isPending} onClick={() => save.mutate(true)}>
              Register anyway
            </Button>
          ) : null}
          <Button variant="primary" busy={save.isPending && !duplicate} onClick={() => save.mutate(false)}>
            {patient ? 'Save' : 'Register'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {duplicate ? (
          <div className="form-error" role="alert">
            {duplicate.message}{' '}
            <Link to={`/directory/${duplicate.fields.patient_id}`} onClick={onClose}>
              Open that patient
            </Link>
          </div>
        ) : save.error && !['name', 'phone', 'email', 'date_of_birth'].some(err) ? (
          <FormError error={errorMessage(save.error)} />
        ) : null}
        <div className="form-row">
          <Field label="Full name" error={err('name')}>
            <Input value={form.name} onChange={set('name')} autoFocus />
          </Field>
          <Field label="Phone" error={err('phone')}>
            <Input inputMode="tel" value={form.phone} onChange={set('phone')} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Date of birth" error={err('date_of_birth')}>
            <Input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} />
          </Field>
          <Field label="Sex">
            <Select value={form.sex} onChange={set('sex')}>
              <option value="unspecified">Not given</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        </div>
        <Field label="Email (optional)" hint="Needed only if they want their own login." error={err('email')}>
          <Input type="email" value={form.email} onChange={set('email')} disabled={patient?.has_login} />
        </Field>
        <div className="form-row">
          <Field label="Address">
            <Input value={form.address} onChange={set('address')} />
          </Field>
          <Field label="Emergency contact">
            <Input value={form.emergency_contact} onChange={set('emergency_contact')} placeholder="Name and phone" />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

function CheckInDialog({
  patient: given,
  booking,
  onClose,
}: {
  patient?: PatientIdentity;
  booking?: QueueDay['expected'][number];
  onClose: () => void;
}) {
  const [patient, setPatient] = useState<PatientIdentity | null>(given ?? null);
  const [q, setQ] = useState('');
  const found = useDirectory(q.trim());
  const doctors = useDoctors();
  const [doctor, setDoctor] = useState(booking?.clinician_id ?? '');
  const [complaint, setComplaint] = useState(booking?.reason ?? '');
  const [urgent, setUrgent] = useState(false);
  const [adding, setAdding] = useState(false);
  const doctorId = doctor || doctors.data?.[0]?.id || '';
  const save = useAction(
    () =>
      api.post<QueueCard>('/queue', {
        patient_id: patient!.id,
        clinician_id: doctorId,
        appointment_id: booking?.id ?? null,
        complaint,
        urgent,
      }),
    {
      success: (c) => `Token ${c.token} for ${c.patient.name}`,
      invalidate: REFRESH,
      onSuccess: onClose,
      quietError: true,
    },
  );
  if (adding)
    return (
      <PatientForm
        initialName={q}
        onClose={() => setAdding(false)}
        onSaved={(p) => {
          setPatient(p);
          setAdding(false);
        }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Check in"
      description={
        patient
          ? `${patient.name} · ${patient.mrn} · ${patient.phone}`
          : 'Find the patient by name, phone or hospital number.'
      }
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!patient || !doctorId}
            onClick={() => save.mutate()}
          >
            Give a token
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        {!patient ? (
          <>
            <Input
              type="search"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, phone or hospital number"
              aria-label="Find a patient"
            />
            <ul className="list pick">
              {(found.data?.patients ?? []).slice(0, 7).map((p) => (
                <li key={p.id}>
                  <button type="button" className="menu-item spread" onClick={() => setPatient(p)}>
                    <span className="strong">{p.name}</span>
                    <span className="small muted num">
                      {p.mrn} · {p.phone}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div>
              <Button size="sm" onClick={() => setAdding(true)}>
                New patient
              </Button>
            </div>
          </>
        ) : (
          <>
            {!given ? (
              <button
                type="button"
                className="link-btn small"
                style={{ justifySelf: 'start' }}
                onClick={() => setPatient(null)}
              >
                Choose someone else
              </button>
            ) : null}
            <Field label="Doctor">
              <Select value={doctorId} disabled={!!booking} onChange={(e) => setDoctor(e.target.value)}>
                {(doctors.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.specialty ? `, ${d.specialty}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Reason for coming" hint="In a few words, for the nurse and doctor.">
              <Input value={complaint} onChange={(e) => setComplaint(e.target.value)} maxLength={300} />
            </Field>
            <Check label="Urgent: see before others" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
          </>
        )}
      </div>
    </Dialog>
  );
}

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

function NewInvoice({ pid, onClose }: { pid: string; onClose: () => void }) {
  const services = useServices();
  const navigate = useNavigate();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const options = (services.data ?? []).filter((s) => s.category !== 'lab' && s.active);
  const chosen = options.filter((s) => counts[s.id]);
  const save = useAction(
    () =>
      api.post<Invoice>('/invoices', {
        patient_id: pid,
        items: chosen.map((s) => ({ service_id: s.id, quantity: counts[s.id] })),
      }),
    {
      success: (i) => `${i.number} created`,
      invalidate: [keys.patient(pid), ['invoices']],
      onSuccess: (i) => navigate(`/billing/${i.id}`),
    },
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="New invoice"
      description="Tests are billed when a doctor orders them."
      footer={
        <>
          <b className="num" style={{ marginRight: 'auto', alignSelf: 'center' }}>
            {rupees(chosen.reduce((n, s) => n + s.price * counts[s.id], 0))}
          </b>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" disabled={!chosen.length} busy={save.isPending} onClick={() => save.mutate()}>
            Create
          </Button>
        </>
      }
    >
      <ul className="list">
        {options.map((s) => (
          <li key={s.id} className="spread" style={{ padding: '8px 0' }}>
            <label htmlFor={`q-${s.id}`}>
              {s.name} <span className="muted num">{rupees(s.price)}</span>
            </label>
            <Input
              id={`q-${s.id}`}
              type="number"
              min={0}
              max={50}
              value={counts[s.id] ?? 0}
              onChange={(e) =>
                setCounts((c) => ({ ...c, [s.id]: Math.max(0, Math.min(50, Number(e.target.value) || 0)) }))
              }
              style={{ width: 80 }}
            />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/* ---------- Billing ---------- */

type Filter = 'due' | 'paid' | 'void' | 'all';

export function Billing() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('show') as Filter) || 'due';
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['invoices', status],
    queryFn: () =>
      api.get<{ invoices: Invoice[]; taken_today: Record<string, number>; due: { amount: number; count: number } }>(
        `/invoices?status=${status}`,
      ),
  });
  const [paying, setPaying] = useState<string | null>(null);
  const taken = Object.entries(data?.taken_today ?? {});
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Billing"
        sub={
          data
            ? `${rupees(taken.reduce((n, [, a]) => n + a, 0))} taken today · ${rupees(data.due.amount)} owed on ${plural(data.due.count, 'invoice')}`
            : undefined
        }
        actions={
          <Segmented
            label="Show"
            value={status}
            onChange={(v) => setParams({ show: v }, { replace: true })}
            options={[
              { value: 'due', label: 'To collect' },
              { value: 'paid', label: 'Paid' },
              { value: 'void', label: 'Void' },
              { value: 'all', label: 'All' },
            ]}
          />
        }
      />
      {taken.length ? (
        <p className="small muted num">
          Today:{' '}
          {taken.map(([m, a]) => `${m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1)} ${rupees(a)}`).join(' · ')}
        </p>
      ) : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} height={26} /> : null}
      {data && !data.invoices.length ? (
        <Empty title={status === 'due' ? 'Nothing left to collect' : 'No invoices here'}>
          Every check-in starts an invoice with the doctor’s fee. Tests are added as they are ordered.
        </Empty>
      ) : null}
      {data?.invoices.length ? (
        <table className="table table-stack">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Patient</th>
              <th className="hide-sm">For</th>
              <th style={{ textAlign: 'right' }}>{status === 'due' ? 'Owed' : 'Total'}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.invoices.map((i) => (
              <tr key={i.id}>
                <td className="num">
                  <Link to={`/billing/${i.id}`}>{i.number}</Link>
                  <span className="xs muted" style={{ display: 'block' }}>
                    {day(i.created_at)}
                  </span>
                </td>
                <td>
                  <Link to={`/directory/${i.patient_id}`} className="strong">
                    {i.patient?.name}
                  </Link>
                </td>
                <td className="small muted hide-sm">{i.items.map((x) => x.name).join(', ')}</td>
                <td className="num" style={{ textAlign: 'right' }}>
                  {rupees(status === 'due' ? i.balance : i.total)}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {i.balance > 0 && i.status !== 'void' ? (
                    <Button size="sm" onClick={() => setPaying(i.id)}>
                      Take payment
                    </Button>
                  ) : (
                    invoiceTag(i)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {paying ? <PaymentDialog id={paying} onClose={() => setPaying(null)} /> : null}
    </div>
  );
}

export function PaymentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useInvoice(id);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<'upi' | 'cash' | 'card' | 'insurance'>('upi');
  const [reference, setReference] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const text = amount ?? (data ? String(data.balance / 100) : '');
  const paise = toPaise(text);
  const problem =
    paise === null
      ? 'Enter an amount, like 500 or 500.50.'
      : data && paise > data.balance
        ? `Only ${rupees(data.balance)} is owed.`
        : undefined;
  const pay = useAction(
    () => api.post<Invoice>(`/invoices/${id}/payments`, { amount: paise, method, reference, key }),
    {
      success: (i) => (i.balance ? `Recorded. ${rupees(i.balance)} still owed.` : 'Paid in full'),
      invalidate: [...REFRESH, ['invoice', id], ['patient']],
      onSuccess: onClose,
      quietError: true,
    },
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Take payment"
      description={
        data ? `${data.patient?.name} · ${data.number} · ${data.items.map((i) => i.name).join(', ')}` : 'Loading…'
      }
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={pay.isPending}
            disabled={!data || !!problem || !paise}
            onClick={() => pay.mutate()}
          >
            Record {paise && !problem ? rupees(paise) : 'payment'}
          </Button>
        </>
      }
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          if (data && paise && !problem) pay.mutate();
        }}
      >
        <FormError error={pay.error ? errorMessage(pay.error) : undefined} />
        <Field label="Amount received (₹)" error={text ? problem : undefined}>
          <Input
            inputMode="decimal"
            className="num"
            value={text}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
            style={{ fontSize: '1.5rem' }}
          />
        </Field>
        <Segmented
          label="Paid by"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'upi', label: 'UPI' },
            { value: 'cash', label: 'Cash' },
            { value: 'card', label: 'Card' },
            { value: 'insurance', label: 'Insurance' },
          ]}
        />
        {method !== 'cash' ? (
          <Field label="Reference (optional)">
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={
                method === 'upi' ? 'UPI transaction ID' : method === 'card' ? 'Approval code' : 'Claim number'
              }
            />
          </Field>
        ) : null}
        <p className="xs muted">
          Record payments after they have been received. No charge is made to the patient’s card or account.
        </p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function BillingInvoice() {
  const { iid = '' } = useParams();
  const user = useUser();
  const { data, isPending, error, refetch } = useInvoice(iid);
  const [open, setOpen] = useState<'pay' | 'discount' | 'refund' | 'void' | null>(null);
  if (isPending) return <Skeleton lines={8} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const live = data.status !== 'void';
  return (
    <div className="paper-page">
      <PrintBar back="/billing" backLabel="Billing" />
      <InvoicePaper invoice={data} />
      <div className="cluster no-print" style={{ marginTop: 20 }}>
        {live && data.balance > 0 ? (
          <Button variant="primary" onClick={() => setOpen('pay')}>
            Take payment
          </Button>
        ) : null}
        {live && data.balance > 0 ? <Button onClick={() => setOpen('discount')}>Discount</Button> : null}
        {live && user.is_admin && data.paid > 0 ? <Button onClick={() => setOpen('refund')}>Refund</Button> : null}
        {live && user.is_admin && data.paid === 0 ? (
          <Button variant="danger" onClick={() => setOpen('void')}>
            Void
          </Button>
        ) : null}
      </div>
      {open === 'pay' ? <PaymentDialog id={iid} onClose={() => setOpen(null)} /> : null}
      {open === 'discount' || open === 'refund' || open === 'void' ? (
        <AdjustDialog invoice={data} kind={open} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  );
}

function AdjustDialog({
  invoice,
  kind,
  onClose,
}: {
  invoice: Invoice;
  kind: 'discount' | 'refund' | 'void';
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(
    kind === 'refund' ? String(invoice.paid / 100) : invoice.discount ? String(invoice.discount / 100) : '',
  );
  const [reason, setReason] = useState('');
  const paise = kind === 'void' ? 0 : toPaise(amount);
  const save = useAction(
    () => api.post(`/invoices/${invoice.id}/${kind}`, kind === 'void' ? { reason } : { amount: paise, reason }),
    {
      success: { discount: 'Discount applied', refund: 'Refund recorded', void: 'Invoice voided' }[kind],
      invalidate: [...REFRESH, ['invoice', invoice.id]],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const text = {
    discount: ['Discount', `Deducted from the subtotal of ${rupees(invoice.subtotal)}.`, 'Apply discount'],
    refund: ['Refund', 'Record the refund after the money has been returned to the patient.', 'Record refund'],
    void: [
      'Void invoice',
      'The invoice stays on record and is excluded from totals. This cannot be undone.',
      'Void invoice',
    ],
  }[kind];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={text[0]}
      description={text[1]}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant={kind === 'void' ? 'danger' : 'primary'}
            busy={save.isPending}
            disabled={paise === null || reason.trim().length < 3}
            onClick={() => save.mutate()}
          >
            {text[2]}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        {kind !== 'void' ? (
          <Field label="Amount (₹)" error={amount && paise === null ? 'Enter an amount, like 100.' : undefined}>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
        ) : null}
        <Field label="Reason">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={kind === 'discount' ? 'Senior citizen' : ''}
          />
        </Field>
      </div>
    </Dialog>
  );
}
