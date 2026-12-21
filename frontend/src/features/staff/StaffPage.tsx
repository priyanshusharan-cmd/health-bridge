import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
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
  Select,
  Skeleton,
  Tag,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day, plural } from '../../lib/format';
import { ME } from '../../lib/auth';
import { useAction } from '../../lib/queries';
import type { ClinicProfile, StaffMember, StaffRole } from '../../lib/types';

export const ROLE: Record<StaffRole, { label: string; can: string }> = {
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
          me.is_demo ? undefined : (
            <Button variant="primary" onClick={() => setInviting(true)}>
              Invite someone
            </Button>
          )
        }
      />
      {me.is_demo ? (
        <Notice tone="quiet" title="This is the shared demo team">
          Invitations and staff changes are unavailable here, because anyone can open the demo clinic.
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
    () =>
      api.post<{ cancelled_visits?: number }>(
        `/staff/${member.id}/${member.status === 'active' ? 'deactivate' : 'reactivate'}`,
      ),
    {
      success: ({ cancelled_visits: visits }) =>
        member.status !== 'active'
          ? `${member.name} has access again`
          : `${member.name} no longer has access${visits ? `. ${plural(visits, 'booked visit')} cancelled and patients told.` : ''}`,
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
          {member.role === 'clinician'
            ? ' Their booked visits are cancelled and the patients are told. Changing a doctor to another role does the same.'
            : ''}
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
