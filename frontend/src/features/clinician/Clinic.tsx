import { Copy, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { DayStaff, type StaffEvent } from '../../components/score';
import {
  Avatar,
  Button,
  Check,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  Legend,
  PageHead,
  Select,
  Skeleton,
  Staff,
  Tag,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day, when } from '../../lib/format';
import { keys, useAction, useAvailability, useInvitations, usePatients, useSchedule } from '../../lib/queries';
import type { Appointment, Availability, Invitation } from '../../lib/types';
import { useNow } from '../../lib/useNow';

/* ---------- Patients ---------- */

export function Patients() {
  const { data, isPending, error, refetch } = usePatients();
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
            <Button variant="primary" onClick={() => setInviting(true)}>
              Invite patient
            </Button>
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
          Patients join by accepting an email invitation. You only ever see patients who have accepted.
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

/* ---------- Invitations ---------- */

function copy(text: string) {
  navigator.clipboard?.writeText(text).then(
    () => toast.success('Link copied'),
    () => toast.error('Could not copy. Select the link and copy it manually.'),
  );
}

export function InviteDialog({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [created, setCreated] = useState<Invitation | null>(null);
  const invite = useAction(() => api.post<Invitation>('/invitations', { email, name }), {
    invalidate: [keys.invitations],
    onSuccess: setCreated,
    quietError: true,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={created ? 'Invitation ready' : 'Invite a patient'}
      description={
        created
          ? `${created.emailed ? 'We emailed it to them. You can also send this link by SMS or WhatsApp.' : 'Send this link to the patient by SMS, WhatsApp or email.'} It works once, for their email address, for 7 days.`
          : 'They create an account with this email, then join your care list.'
      }
      footer={
        created ? (
          <>
            <Button
              onClick={() => {
                setCreated(null);
                setEmail('');
                setName('');
              }}
            >
              Invite another
            </Button>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" busy={invite.isPending} onClick={() => invite.mutate()}>
              Create invitation
            </Button>
          </>
        )
      }
    >
      {created ? (
        <div className="stack">
          <div className="input-group">
            <Input readOnly value={created.url} onFocus={(e) => e.target.select()} aria-label="Invitation link" />
            <Button onClick={() => copy(created.url!)}>
              <Copy size={14} /> Copy
            </Button>
          </div>
          <p className="small muted">
            For {created.email}. Expires {day(created.expires_at)}.
          </p>
        </div>
      ) : (
        <div className="form-grid">
          {invite.error && !fieldError(invite.error, 'email') ? (
            <div className="form-error">{errorMessage(invite.error)}</div>
          ) : null}
          <Field label="Patient’s email" error={fieldError(invite.error, 'email')}>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Field label="Name (optional)" hint="Only you see this, to recognise the invitation.">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
      )}
    </Dialog>
  );
}

export function Invitations() {
  const { data, isPending, error, refetch } = useInvitations();
  const [inviting, setInviting] = useState(false);
  const revoke = useAction((id: string) => api.del(`/invitations/${id}`), {
    success: 'Invitation revoked',
    invalidate: [keys.invitations],
  });
  const statusTag = (s: Invitation['status']) =>
    s === 'accepted' ? (
      <Tag tone="solid">Joined</Tag>
    ) : s === 'pending' ? (
      <Tag tone="ink">Waiting</Tag>
    ) : (
      <Tag>{s === 'expired' ? 'Expired' : 'Revoked'}</Tag>
    );
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Invitations"
        sub="Patients join your care list by accepting an invitation."
        actions={
          <Button variant="primary" onClick={() => setInviting(true)}>
            Invite patient
          </Button>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={4} /> : null}
      {data && !data.length ? (
        <Empty title="No invitations sent">
          Invite a patient by email. The link works once, for that address, for 7 days.
        </Empty>
      ) : null}
      {data?.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Patient</th>
              <th>Status</th>
              <th className="hide-sm">Sent</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((i) => (
              <tr key={i.id}>
                <td>
                  <span className="strong">{i.name || i.email}</span>
                  {i.name ? (
                    <span className="xs muted" style={{ display: 'block' }}>
                      {i.email}
                    </span>
                  ) : null}
                </td>
                <td>{statusTag(i.status)}</td>
                <td className="hide-sm small muted">
                  {ago(i.created_at)}
                  {i.status === 'pending' ? (
                    <span className="xs" style={{ display: 'block' }}>
                      expires {day(i.expires_at)}
                    </span>
                  ) : null}
                  {i.accepted_at ? (
                    <span className="xs" style={{ display: 'block' }}>
                      joined {ago(i.accepted_at)}
                    </span>
                  ) : null}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {i.status === 'pending' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => revoke.mutate(i.id)}
                      aria-label={`Revoke invitation for ${i.email}`}
                    >
                      <Trash2 size={14} /> Revoke
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {inviting ? <InviteDialog onClose={() => setInviting(false)} /> : null}
    </div>
  );
}

/* ---------- Schedule ---------- */

/** Consecutive free slots become one open-time band. */
function mergeRanges(starts: string[], step: number): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const s of [...starts].sort()) {
    const t = Date.parse(s);
    const last = out.at(-1);
    if (last && Date.parse(last.end) === t) last.end = new Date(t + step).toISOString();
    else out.push({ start: s, end: new Date(t + step).toISOString() });
  }
  return out;
}

function mondayOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function Schedule() {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const { data, isPending, error, refetch } = useSchedule(isoDate(week), 7);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<Appointment | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => new Date(week.getFullYear(), week.getMonth(), week.getDate() + i));
  const hours = useMemo(() => {
    const ws = data?.availability.windows ?? [];
    if (!ws.length) return { from: 9, to: 18 };
    return {
      from: Math.min(...ws.map((w) => Number(w.start.slice(0, 2)))),
      to: Math.max(...ws.map((w) => Number(w.end.slice(0, 2)) + (w.end.endsWith('00') ? 0 : 1))),
    };
  }, [data]);
  const shift = (n: number) => setWeek((w) => new Date(w.getFullYear(), w.getMonth(), w.getDate() + n * 7));
  const booked = (data?.appointments ?? []).filter((a) => a.status === 'booked').length;

  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Schedule"
        sub={`${day(days[0])} – ${day(days[6], { year: true })} · ${booked} visit${booked === 1 ? '' : 's'} booked`}
        actions={
          <>
            <Button size="sm" onClick={() => shift(-1)} aria-label="Previous week">
              ←
            </Button>
            <Button size="sm" onClick={() => setWeek(mondayOf(new Date()))}>
              This week
            </Button>
            <Button size="sm" onClick={() => shift(1)} aria-label="Next week">
              →
            </Button>
            <Button variant="primary" onClick={() => setEditing(true)}>
              Opening hours
            </Button>
          </>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} height={40} /> : null}
      {data && !data.availability.windows.length ? (
        <Empty
          title="Set your opening hours"
          action={
            <Button variant="primary" onClick={() => setEditing(true)}>
              Set opening hours
            </Button>
          }
        >
          Patients on your care list book from the slots these hours create.
        </Empty>
      ) : null}
      {data ? (
        <div className="week">
          {days.map((d) => {
            const key = isoDate(d);
            const appts = data.appointments.filter((a) => isoDate(new Date(a.starts_at)) === key);
            const slots = data.slots.filter((s) => isoDate(new Date(s)) === key);
            const events: StaffEvent[] = appts.map((a) => ({
              id: a.id,
              start: a.starts_at,
              end: a.ends_at,
              label: a.patient?.name.split(' ')[0] ?? 'Patient',
              sub: a.mode === 'video' ? 'Video' : undefined,
              fill: a.status === 'completed' ? 'fill-done' : a.status === 'no_show' ? 'fill-stale' : 'fill-you',
            }));
            const taken = new Set(appts.map((a) => a.starts_at));
            const step = (data.availability.slot_minutes || 20) * 60_000;
            return (
              <div key={key} className="week-day" data-today={isoDate(new Date()) === key}>
                <h3>{d.toLocaleDateString(undefined, { weekday: 'short' })}</h3>
                <div className="display" style={{ fontSize: '1.5rem' }}>
                  {d.getDate()}
                </div>
                {slots.length || events.length ? (
                  <div>
                    <DayStaff
                      day={d}
                      events={events}
                      fromHour={hours.from}
                      toHour={hours.to}
                      pxPerHour={64}
                      emptySlots={mergeRanges(
                        slots.filter((s) => !taken.has(s)),
                        step,
                      )}
                    />
                    <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                      {appts.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className="link-btn xs"
                          style={{ textAlign: 'left' }}
                          onClick={() => setOpen(a)}
                        >
                          {new Date(a.starts_at).toLocaleTimeString(undefined, {
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })}{' '}
                          {a.patient?.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="xs muted" style={{ marginTop: 8 }}>
                    Closed
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
      {editing && data ? <AvailabilityDialog current={data.availability} onClose={() => setEditing(false)} /> : null}
      {open ? <AppointmentDialog appt={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function AppointmentDialog({ appt, onClose }: { appt: Appointment; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/appointments/${appt.id}/cancel`, { reason }), {
    success: 'Visit cancelled. The patient has been told.',
    invalidate: [['schedule'], keys.today],
    onSuccess: onClose,
  });
  const outcome = useAction(
    (status: 'completed' | 'no_show') => api.post(`/appointments/${appt.id}/outcome`, { status }),
    { success: 'Visit updated', invalidate: [['schedule'], keys.today], onSuccess: onClose },
  );
  const started = Date.parse(appt.starts_at) <= useNow();
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={appt.patient?.name ?? 'Visit'}
      description={`${when(appt.starts_at)} · ${appt.mode === 'video' ? 'Video call' : appt.location}`}
      footer={
        appt.status === 'booked' ? (
          started ? (
            <>
              <Button onClick={() => outcome.mutate('no_show')}>Did not attend</Button>
              <Button variant="primary" onClick={() => outcome.mutate('completed')}>
                Mark as seen
              </Button>
            </>
          ) : (
            <Button variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel visit
            </Button>
          )
        ) : undefined
      }
    >
      <div className="stack">
        {appt.reason ? <p>Reason given: {appt.reason}</p> : null}
        <Link to={`/patients/${appt.patient_id}/brief`} onClick={onClose}>
          Open the brief
        </Link>
        {appt.status === 'booked' && !started ? (
          <Field label="Reason for cancelling (sent to the patient)">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="I am away that day. Please book another slot."
            />
          </Field>
        ) : null}
        {appt.status !== 'booked' ? <Tag>{appt.status.replace('_', ' ')}</Tag> : null}
      </div>
    </Dialog>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function AvailabilityDialog({ current, onClose }: { current: Availability; onClose: () => void }) {
  const availability = useAvailability();
  const user = useUser();
  const [form, setForm] = useState<Availability>(availability.data ?? current);
  const save = useAction(() => api.put('/me/availability', form), {
    success: 'Opening hours saved',
    invalidate: [keys.availability, ['schedule'], ['slots']],
    onSuccess: onClose,
    quietError: true,
  });
  const update = (i: number, patch: Partial<Availability['windows'][number]>) =>
    setForm((f) => ({ ...f, windows: f.windows.map((w, j) => (j === i ? { ...w, ...patch } : w)) }));
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title="Opening hours"
      description="Patients on your care list book from slots inside these hours."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save hours
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error ? <div className="form-error">{errorMessage(save.error)}</div> : null}
        <div className="form-row">
          <Field label="Visit length">
            <Select
              value={form.slot_minutes}
              onChange={(e) => setForm((f) => ({ ...f, slot_minutes: Number(e.target.value) }))}
            >
              {[10, 15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Time zone">
            <Input value={form.timezone} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))} />
          </Field>
        </div>
        <Field label="Where in-person visits happen">
          <Input
            value={form.location}
            onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
            placeholder={user.organization?.name ? `${user.organization.name} · Room 2` : 'Clinic name and room'}
          />
        </Field>
        <div className="cluster">
          <Check
            label="In-person visits"
            checked={form.in_person}
            onChange={(e) => setForm((f) => ({ ...f, in_person: e.target.checked }))}
          />
          <Check
            label="Video visits"
            checked={form.video}
            onChange={(e) => setForm((f) => ({ ...f, video: e.target.checked }))}
          />
        </div>
        <div className="field">
          <span className="label">Weekly hours</span>
          {form.windows.map((w, i) => (
            <div key={i} className="cluster" style={{ flexWrap: 'nowrap' }}>
              <Select
                value={w.weekday}
                onChange={(e) => update(i, { weekday: Number(e.target.value) })}
                aria-label="Day"
                style={{ maxWidth: 170 }}
              >
                {WEEKDAYS.map((d, n) => (
                  <option key={d} value={n}>
                    {d}
                  </option>
                ))}
              </Select>
              <Input
                type="time"
                value={w.start}
                onChange={(e) => update(i, { start: e.target.value })}
                aria-label="From"
                style={{ maxWidth: 130 }}
              />
              <span className="muted">to</span>
              <Input
                type="time"
                value={w.end}
                onChange={(e) => update(i, { end: e.target.value })}
                aria-label="Until"
                style={{ maxWidth: 130 }}
              />
              <Button
                variant="icon"
                aria-label="Remove these hours"
                onClick={() => setForm((f) => ({ ...f, windows: f.windows.filter((_, j) => j !== i) }))}
              >
                <Trash2 size={16} />
              </Button>
            </div>
          ))}
          <div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setForm((f) => ({ ...f, windows: [...f.windows, { weekday: 0, start: '09:30', end: '13:30' }] }))
              }
            >
              <Plus size={14} /> Add hours
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
