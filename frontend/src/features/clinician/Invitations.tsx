import { Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, Empty, ErrorState, Field, Input, Notice, PageHead, Skeleton, Tag } from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day } from '../../lib/format';
import { keys, useAction, useInvitations } from '../../lib/queries';
import type { Invitation } from '../../lib/types';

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
          ? `${created.emailed ? 'An email is on its way. You can also share this link by SMS or WhatsApp.' : 'Share this link with the patient by SMS, WhatsApp or email.'} It can be used once, by this email address, within 7 days.`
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
          <Field label="Name (optional)" hint="Shown only in your list of invitations.">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
      )}
    </Dialog>
  );
}

function DemoClosed() {
  return (
    <Notice tone="quiet" title="Invitations are unavailable in the demo clinic">
      Anyone can open the demo, so real patients cannot be added to it. Create a clinic account to invite your own.
    </Notice>
  );
}

export function Invitations() {
  const { data, isPending, error, refetch } = useInvitations();
  const { is_demo } = useUser();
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
          is_demo ? undefined : (
            <Button variant="primary" onClick={() => setInviting(true)}>
              Invite patient
            </Button>
          )
        }
      />
      {is_demo ? <DemoClosed /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={4} /> : null}
      {data && !data.length ? (
        <Empty title="No invitations sent">
          Invite a patient by email. Each link can be used once, by that address, within 7 days.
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
