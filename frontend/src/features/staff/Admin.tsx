import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  Button,
  Check,
  Dialog,
  ErrorState,
  Field,
  FormError,
  Input,
  Notice,
  PageHead,
  Segmented,
  Select,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day, plural, rupees, toPaise } from '../../lib/format';
import { ME } from '../../lib/auth';
import { useAction, useDoctors, useServices } from '../../lib/queries';
import type { ClinicProfile, Report, Service, StaffMember, StaffRole } from '../../lib/types';

const ROLE: Record<StaffRole, { label: string; can: string }> = {
  clinician: { label: 'Doctor', can: 'Sees patients on their own list, writes notes, prescribes and orders tests.' },
  nurse: {
    label: 'Nurse',
    can: 'Records measurements and sees medicines and allergies. No access to notes, records or bills.',
  },
  reception: {
    label: 'Front desk',
    can: 'Registers patients, books and checks in visits, takes payments. No medical access.',
  },
  lab: { label: 'Laboratory', can: 'Collects samples, enters and releases results. No other access.' },
  admin: { label: 'Administrator', can: 'Manages staff, prices, billing and reports. Cannot open medical records.' },
};

/* ---------- Overview ---------- */

export function ClinicOverview() {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['reports', days],
    queryFn: () => api.get<Report>(`/reports?days=${days}`),
    placeholderData: (d) => d,
  });
  return (
    <div className="stack-lg">
      <PageHead
        title="Clinic"
        sub={data ? `${day(data.from)} to ${day(data.to, { year: true })}` : undefined}
        actions={
          <Segmented
            label="Period"
            value={days}
            onChange={setDays}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
            ]}
          />
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={8} height={28} /> : null}
      {data ? (
        <>
          <p className="lede num">
            <b>{plural(data.visits.seen, 'visit')}</b> seen, with a typical wait of{' '}
            <b>{data.median_wait === null ? 'unknown length' : `${data.median_wait} minutes`}</b>.{' '}
            <b>{rupees(data.money.collected)}</b> collected;{' '}
            <Link to="/billing">{rupees(data.money.due)} is still owed</Link>.
          </p>
          <DayBars report={data} />
          <div className="cols cols-2">
            <section>
              <div className="section-head">
                <h2>Doctors</h2>
              </div>
              <Bars
                rows={data.doctors.map((d) => ({
                  name: d.name,
                  value: d.seen,
                  text: `${d.seen} seen${d.median_wait !== null ? `, ${d.median_wait} min wait` : ''}`,
                }))}
                empty="No visits in this period."
              />
              <div className="section-head" style={{ marginTop: 36 }}>
                <h2>What was billed</h2>
              </div>
              <Bars
                rows={data.services.map((s) => ({
                  name: s.name,
                  value: s.amount,
                  text: `${rupees(s.amount)} · ${s.count}`,
                }))}
                empty="Nothing billed in this period."
              />
            </section>
            <aside className="stack-lg">
              <section>
                <div className="section-head">
                  <h2>How people paid</h2>
                </div>
                <Bars
                  rows={data.money.by_method
                    .filter((m) => m.amount > 0)
                    .sort((a, b) => b.amount - a.amount)
                    .map((m) => ({
                      name: m.key === 'upi' ? 'UPI' : m.key[0].toUpperCase() + m.key.slice(1),
                      value: m.amount,
                      text: rupees(m.amount),
                    }))}
                  empty="No payments in this period."
                />
              </section>
              <section>
                <div className="section-head">
                  <h2>Also</h2>
                </div>
                <dl className="kv num">
                  <dt>Walk-ins</dt>
                  <dd>
                    {data.visits.walk_in} of {data.visits.total}
                  </dd>
                  <dt>Left unseen</dt>
                  <dd>{data.visits.left}</dd>
                  <dt>Missed bookings</dt>
                  <dd>{data.visits.no_show}</dd>
                  <dt>Time with doctor</dt>
                  <dd>{data.median_consult === null ? '—' : `${data.median_consult} min, typically`}</dd>
                  <dt>Registered</dt>
                  <dd>
                    {data.patients} people, {data.new_patients} new
                  </dd>
                </dl>
              </section>
            </aside>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Visits and money share one time axis but never one scale. */
function DayBars({ report }: { report: Report }) {
  const [at, setAt] = useState<number | null>(null);
  const rows = report.visits.by_day.map((d) => ({
    ...d,
    money: report.money.by_day.find((m) => m.key === d.day)?.amount ?? 0,
  }));
  const most = Math.max(1, ...rows.map((r) => r.seen + r.left));
  const top = Math.max(1, ...rows.map((r) => r.money));
  const shown = at !== null ? rows[at] : null;
  const label = (i: number) =>
    rows.length <= 7 ||
    i === 0 ||
    i === rows.length - 1 ||
    (rows.length <= 31 ? i % 7 === 0 && rows.length - 1 - i > 3 : i % 15 === 0 && rows.length - 1 - i > 7)
      ? day(rows[i].day)
      : '';
  return (
    <figure className="daybars" onMouseLeave={() => setAt(null)}>
      <div className="spread" style={{ minHeight: 24 }}>
        <span className="legend label muted">
          <span>
            <i className="fill-done" />
            Seen
          </span>
          <span>
            <i className="fill-stale" />
            Left unseen
          </span>
        </span>
        <span className="small num" aria-live="polite">
          {shown
            ? `${day(shown.day, { weekday: true })}: ${shown.seen} seen${shown.left ? `, ${shown.left} left` : ''}, ${rupees(shown.money)} collected`
            : ''}
        </span>
      </div>
      {(['visits', 'money'] as const).map((kind) => (
        <div key={kind} className="daybars-plot">
          <span className="xs muted num daybars-max">
            {kind === 'visits' ? `${most} a day` : `${rupees(top)} a day`}
          </span>
          <div
            className="daybars-row"
            style={{ height: kind === 'visits' ? 130 : 80 }}
            role="img"
            aria-label={
              kind === 'visits'
                ? `Visits per day, ${report.visits.seen} seen in total`
                : `Money collected per day, ${rupees(report.money.collected)} in total`
            }
          >
            {rows.map((r, i) => (
              <span key={r.day} className="daybars-col" data-on={at === i || undefined} onMouseEnter={() => setAt(i)}>
                {kind === 'visits' ? (
                  <>
                    {r.left ? <i className="fill-stale" style={{ height: `${(r.left / most) * 100}%` }} /> : null}
                    <i className="fill-done" style={{ height: `${(r.seen / most) * 100}%` }} />
                  </>
                ) : (
                  <i className="fill-you" style={{ height: `${(Math.max(0, r.money) / top) * 100}%` }} />
                )}
              </span>
            ))}
          </div>
          <span className="label muted">{kind === 'visits' ? 'Visits' : 'Collected'}</span>
        </div>
      ))}
      <div className="daybars-axis xs muted num" aria-hidden="true">
        {rows.map((r, i) => (
          <span key={r.day}>{label(i)}</span>
        ))}
      </div>
      <details>
        <summary className="small muted" style={{ cursor: 'pointer' }}>
          Show as a table
        </summary>
        <table className="table" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Day</th>
              <th>Seen</th>
              <th>Left</th>
              <th>Collected</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.day} className="num">
                <td>{day(r.day, { weekday: true })}</td>
                <td>{r.seen}</td>
                <td>{r.left}</td>
                <td>{rupees(r.money)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function Bars({ rows, empty }: { rows: { name: string; value: number; text: string }[]; empty: string }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.name}>
          <span className="small">{r.name}</span>
          <span className="small num muted">{r.text}</span>
          <i className="fill-done" style={{ width: `${Math.max(1, (r.value / top) * 100)}%` }} aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
}

/* ---------- Staff ---------- */

export function StaffPage() {
  const me = useUser();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['staff'],
    queryFn: () =>
      api.get<{
        staff: StaffMember[];
        invited: { id: string; name: string; email: string; role: StaffRole; department: string; expires_at: string }[];
      }>('/staff'),
  });
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const revoke = useAction((id: string) => api.del(`/staff/invitations/${id}`), {
    success: 'Invitation revoked',
    invalidate: [['staff']],
  });
  return (
    <div className="stack-lg">
      <PageHead
        title="Staff"
        sub={
          data
            ? `${plural(data.staff.filter((s) => s.status === 'active').length, 'person', 'people')} with access`
            : undefined
        }
        actions={
          <Button variant="primary" onClick={() => setInviting(true)}>
            Invite someone
          </Button>
        }
      />
      {me.is_demo ? (
        <Notice tone="quiet" title="This is the shared demo team">
          Staff changes are unavailable in the demo clinic, because its accounts are shared.
        </Notice>
      ) : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={5} height={28} /> : null}
      {data ? (
        <table className="table table-stack">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th className="hide-sm">Department</th>
              <th className="hide-sm">Two-step</th>
              <th className="hide-sm">Last signed in</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.id} style={s.status === 'deactivated' ? { color: 'var(--mute)' } : undefined}>
                <td>
                  <span className="strong">{s.name}</span>
                  {s.id === me.id ? <span className="muted"> (you)</span> : null}
                  <span className="xs muted" style={{ display: 'block' }}>
                    {s.email}
                  </span>
                </td>
                <td>
                  {ROLE[s.role].label}
                  {s.is_admin && s.role !== 'admin' ? (
                    <span className="xs muted" style={{ display: 'block' }}>
                      and administrator
                    </span>
                  ) : null}
                </td>
                <td className="hide-sm">{s.department || '—'}</td>
                <td className="hide-sm small">{s.two_step ? 'On' : <span className="muted">Off</span>}</td>
                <td className="hide-sm small muted">{s.last_login_at ? ago(s.last_login_at) : 'Never'}</td>
                <td style={{ textAlign: 'right' }}>
                  {s.status === 'deactivated' ? <Tag>No access</Tag> : null}{' '}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                    Change
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {data?.invited.length ? (
        <section>
          <div className="section-head">
            <h2>Invited</h2>
          </div>
          <ul className="list">
            {data.invited.map((i) => (
              <li key={i.id} className="spread" style={{ padding: '10px 0' }}>
                <span>
                  <b>{i.name}</b>{' '}
                  <span className="muted">
                    {i.email} · {ROLE[i.role].label} · expires {day(i.expires_at)}
                  </span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => revoke.mutate(i.id)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {inviting ? <InviteStaff onClose={() => setInviting(false)} /> : null}
      {editing ? <EditStaff member={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function RoleFields({
  role,
  department,
  admin,
  onChange,
}: {
  role: StaffRole;
  department: string;
  admin: boolean;
  onChange: (p: { role?: StaffRole; department?: string; is_admin?: boolean }) => void;
}) {
  const clinic = useQuery({ queryKey: ['clinic'], queryFn: () => api.get<ClinicProfile>('/clinic') });
  return (
    <>
      <div className="form-row">
        <Field label="Role">
          <Select value={role} onChange={(e) => onChange({ role: e.target.value as StaffRole })}>
            {(Object.keys(ROLE) as StaffRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE[r].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Department">
          <Input value={department} onChange={(e) => onChange({ department: e.target.value })} list="departments" />
        </Field>
        <datalist id="departments">
          {(clinic.data?.departments ?? []).map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
      </div>
      <p className="small muted">{ROLE[role].can}</p>
      {role !== 'admin' ? (
        <Check
          label="Also an administrator: can manage staff, prices, billing and reports"
          checked={admin}
          onChange={(e) => onChange({ is_admin: e.target.checked })}
        />
      ) : null}
    </>
  );
}

function InviteStaff({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    role: 'reception' as StaffRole,
    department: '',
    is_admin: false,
  });
  const [link, setLink] = useState('');
  const invite = useAction(() => api.post<{ url: string; emailed: boolean }>('/staff/invitations', form), {
    invalidate: [['staff']],
    onSuccess: (r) => setLink(r.url),
    quietError: true,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={link ? (invite.data?.emailed ? 'Invitation sent' : 'Send this link') : 'Invite someone'}
      description={
        link
          ? `It works once, for ${form.email}, for 7 days.${invite.data?.emailed ? ' An email is on its way; you can also share the link directly.' : ' Email is not set up, so please share the link directly.'}`
          : undefined
      }
      footer={
        link ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Close</Button>
            <Button variant="primary" busy={invite.isPending} onClick={() => invite.mutate()}>
              Create link
            </Button>
          </>
        )
      }
    >
      {link ? (
        <div className="input-group">
          <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invitation link" />
          <Button
            onClick={() =>
              navigator.clipboard.writeText(link).then(
                () => toast.success('Link copied'),
                () => toast.error('Select the link and copy it'),
              )
            }
          >
            Copy
          </Button>
        </div>
      ) : (
        <div className="form-grid">
          <FormError
            error={
              invite.error && !fieldError(invite.error, 'name') && !fieldError(invite.error, 'email')
                ? errorMessage(invite.error)
                : undefined
            }
          />
          <Field label="Name" error={fieldError(invite.error, 'name')}>
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} autoFocus />
          </Field>
          <Field label="Work email" error={fieldError(invite.error, 'email')}>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </Field>
          <RoleFields
            role={form.role}
            department={form.department}
            admin={form.is_admin}
            onChange={(p) => setForm((f) => ({ ...f, ...p }))}
          />
        </div>
      )}
    </Dialog>
  );
}

function EditStaff({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const me = useUser();
  const [form, setForm] = useState({ role: member.role, department: member.department, is_admin: member.is_admin });
  const invalidate = [['staff'], ME, ['doctors']];
  const save = useAction(() => api.put(`/staff/${member.id}`, form), {
    success: `${member.name} updated`,
    invalidate,
    onSuccess: onClose,
    quietError: true,
  });
  const toggle = useAction(
    () => api.post(`/staff/${member.id}/${member.status === 'active' ? 'deactivate' : 'reactivate'}`),
    {
      success: member.status === 'active' ? `${member.name} no longer has access` : `${member.name} has access again`,
      invalidate,
      onSuccess: onClose,
      quietError: true,
    },
  );
  const reset = useAction(() => api.post(`/staff/${member.id}/reset-two-step`), {
    success: `${member.name} was signed out and will set up a new phone at the next sign-in`,
    invalidate,
    onSuccess: onClose,
    quietError: true,
  });
  const error = save.error ?? toggle.error ?? reset.error;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={member.name}
      description={member.email}
      footer={
        <>
          {member.id !== me.id ? (
            <Button
              variant={member.status === 'active' ? 'danger' : 'default'}
              style={{ marginRight: 'auto' }}
              busy={toggle.isPending}
              onClick={() => toggle.mutate()}
            >
              {member.status === 'active' ? 'Remove access' : 'Restore access'}
            </Button>
          ) : null}
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={error ? errorMessage(error) : undefined} />
        <RoleFields
          role={form.role}
          department={form.department}
          admin={form.is_admin}
          onChange={(p) => setForm((f) => ({ ...f, ...p }))}
        />
        <p className="xs muted">
          Removing access signs them out everywhere at once. Notes and results they signed keep their name.
        </p>
        {member.two_step && member.id !== me.id ? (
          <div className="spread" style={{ borderTop: '1px solid var(--rule)', paddingTop: 14 }}>
            <p className="small muted" style={{ maxWidth: '38ch' }}>
              For staff who have lost both their phone and recovery codes. Confirm their identity first.
            </p>
            <Button size="sm" busy={reset.isPending} onClick={() => reset.mutate()}>
              Reset two-step
            </Button>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

/* ---------- Services and prices ---------- */

const CATEGORY: Record<Service['category'], string> = {
  consultation: 'Consultations',
  lab: 'Laboratory tests',
  procedure: 'Procedures',
  other: 'Other',
};

export function PriceList() {
  const { data, isPending, error, refetch } = useServices();
  const doctors = useDoctors();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  return (
    <div className="stack-lg">
      <PageHead
        title="Prices"
        sub="What the clinic offers and charges. Changes apply to new invoices only."
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            Add service
          </Button>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={8} height={22} /> : null}
      {(Object.keys(CATEGORY) as Service['category'][]).map((c) => {
        const rows = (data ?? []).filter((s) => s.category === c);
        return rows.length ? (
          <section key={c}>
            <div className="section-head">
              <h2>{CATEGORY[c]}</h2>
            </div>
            <ul className="list">
              {rows.map((s) => (
                <li key={s.id} className="spread" style={{ padding: '10px 0' }}>
                  <span style={{ minWidth: 0 }}>
                    <span className={cx(s.active ? 'strong' : 'muted')}>{s.name}</span>{' '}
                    {!s.active ? <Tag>Not offered</Tag> : null}
                    <span className="xs muted" style={{ display: 'block' }}>
                      {[
                        s.code,
                        s.clinician_id ? doctors.data?.find((d) => d.id === s.clinician_id)?.name : '',
                        s.analytes.map((a) => a.name).join(', '),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="cluster num" style={{ flexWrap: 'nowrap' }}>
                    {rupees(s.price)}{' '}
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                      Change
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
      {editing ? <ServiceDialog service={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

type Row = { name: string; unit: string; low: string; high: string; femaleLow: string; femaleHigh: string };

function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const doctors = useDoctors();
  const [form, setForm] = useState({
    name: service?.name ?? '',
    code: service?.code ?? '',
    category: service?.category ?? ('procedure' as Service['category']),
    price: service ? String(service.price / 100) : '',
    clinician_id: service?.clinician_id ?? '',
    active: service?.active ?? true,
  });
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
  const [rows, setRows] = useState<Row[]>(
    (service?.analytes ?? []).map((a) => ({
      name: a.name,
      unit: a.unit,
      low: text(a.low),
      high: text(a.high),
      femaleLow: text(a.female?.[0]),
      femaleHigh: text(a.female?.[1]),
    })),
  );
  const price = toPaise(form.price);
  const number = (s: string) => (s.trim() === '' ? null : Number(s));
  const save = useAction(
    () => {
      const analytes =
        form.category === 'lab'
          ? rows
              .filter((r) => r.name.trim())
              .map((r) => ({
                name: r.name.trim(),
                unit: r.unit,
                low: number(r.low),
                high: number(r.high),
                female: r.femaleLow && r.femaleHigh ? [Number(r.femaleLow), Number(r.femaleHigh)] : null,
              }))
          : [];
      const body = {
        ...form,
        price,
        analytes,
        clinician_id: form.category === 'consultation' && form.clinician_id ? form.clinician_id : null,
      };
      return service ? api.put(`/services/${service.id}`, body) : api.post('/services', body);
    },
    { success: 'Price list updated', invalidate: [['services']], onSuccess: onClose, quietError: true },
  );
  const row = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={service ? service.name : 'Add service'}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={price === null || form.name.trim().length < 2 || form.code.trim().length < 2}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        <div className="form-row">
          <Field label="Name">
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              autoFocus={!service}
            />
          </Field>
          <Field label="Code">
            <Input
              value={form.code}
              onChange={(e) =>
                setForm((f) => ({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }))
              }
              placeholder="PROC-ECG"
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Kind">
            <Select
              value={form.category}
              disabled={!!service}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as Service['category'] }))}
            >
              <option value="consultation">Consultation</option>
              <option value="lab">Laboratory test</option>
              <option value="procedure">Procedure</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Price (₹)" error={form.price && price === null ? 'Enter an amount, like 500.' : undefined}>
            <Input
              inputMode="decimal"
              value={form.price}
              onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
            />
          </Field>
        </div>
        {form.category === 'consultation' ? (
          <Field label="Fee for" hint="A fee set for one doctor replaces the standard fee.">
            <Select
              value={form.clinician_id}
              onChange={(e) => setForm((f) => ({ ...f, clinician_id: e.target.value }))}
            >
              <option value="">Every doctor (standard fee)</option>
              {(doctors.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {form.category === 'lab' ? (
          <div className="field">
            <span className="label">Measurements and reference intervals</span>
            <span className="field-hint">
              Use your own laboratory’s intervals. Results outside them are marked high or low.
            </span>
            <div className="analytes">
              {rows.map((r, i) => (
                <div key={i} className="analyte">
                  <Input
                    aria-label="Measurement"
                    placeholder="Haemoglobin"
                    value={r.name}
                    onChange={(e) => row(i, { name: e.target.value })}
                  />
                  <Input
                    aria-label="Unit"
                    placeholder="g/dL"
                    value={r.unit}
                    onChange={(e) => row(i, { unit: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Lowest normal"
                    placeholder="Low"
                    value={r.low}
                    onChange={(e) => row(i, { low: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Highest normal"
                    placeholder="High"
                    value={r.high}
                    onChange={(e) => row(i, { high: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Lowest normal for women"
                    placeholder="Low, women"
                    value={r.femaleLow}
                    onChange={(e) => row(i, { femaleLow: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Highest normal for women"
                    placeholder="High, women"
                    value={r.femaleHigh}
                    onChange={(e) => row(i, { femaleHigh: e.target.value })}
                  />
                  <Button
                    variant="icon"
                    aria-label={`Remove ${r.name || 'measurement'}`}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  >
                    <X size={16} />
                  </Button>
                </div>
              ))}
            </div>
            <div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setRows((rs) => [...rs, { name: '', unit: '', low: '', high: '', femaleLow: '', femaleHigh: '' }])
                }
              >
                <Plus size={14} /> Add measurement
              </Button>
            </div>
          </div>
        ) : null}
        {service ? (
          <Check
            label="Offered now"
            checked={form.active}
            onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
          />
        ) : null}
      </div>
    </Dialog>
  );
}

/* ---------- Clinic details and activity ---------- */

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
        <Textarea value={form.departments} onChange={set('departments')} />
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
