import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Button, FormError, Notice } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useTitle } from '../../lib/useTitle';
import { AuthFrame } from './Frame';

export function Join() {
  useTitle('Invitation');
  const { token = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const info = useQuery({
    queryKey: ['invite', token],
    queryFn: () =>
      api.get<{
        valid: boolean;
        status?: string;
        kind: 'patient' | 'staff' | 'claim';
        role: string | null;
        clinic: string | null;
        clinician: string;
        specialty: string;
        email: string;
        email_hint: string;
      }>(`/invitations/lookup/${token}`),
  });
  const accept = useMutation({
    mutationFn: () => api.post('/invitations/accept', { token }),
    onSuccess: () => {
      void qc.invalidateQueries();
      if (info.data?.kind === 'claim') toast.success(`Your record from ${info.data.clinic} is now in your account`);
      navigate('/', { replace: true });
    },
  });

  return (
    <AuthFrame>
      {info.isPending ? <div className="skeleton" style={{ height: 120 }} /> : null}
      {info.data && !info.data.valid ? (
        <div className="stack">
          <h2>Link expired</h2>
          <p className="muted">This invitation has expired or was already used. Ask your clinic to send a new one.</p>
          <Link to="/signin">Go to sign in</Link>
        </div>
      ) : null}
      {info.data?.valid ? (
        <div className="stack-lg">
          <div className="stack" style={{ gap: 8 }}>
            <h2>
              {info.data.kind === 'staff'
                ? `Join ${info.data.clinic}`
                : info.data.kind === 'claim'
                  ? 'Your record is ready'
                  : 'Join your care team'}
            </h2>
            <p>
              <b>{info.data.clinician}</b>
              {info.data.specialty ? `, ${info.data.specialty}` : ''}
              {info.data.clinic ? ` at ${info.data.clinic}` : ''} invited <b>{info.data.email_hint}</b>{' '}
              {info.data.kind === 'staff'
                ? 'to join the staff.'
                : info.data.kind === 'claim'
                  ? 'to see their visits, results and bills.'
                  : 'to share visit details and records before appointments.'}
            </p>
            {info.data.role ? <p className="muted">Your role: {info.data.role}</p> : null}
          </div>
          {user && info.data.kind === 'staff' ? (
            <WrongAccount name={user.name} hint="This invitation needs its own account." />
          ) : user ? (
            user.email === info.data.email ? (
              <div className="stack">
                {info.data.kind === 'claim' ? (
                  <p>
                    You are signed in as <b>{user.name}</b>. This record will be added to your account, next to
                    everything already in it.
                  </p>
                ) : null}
                <FormError error={accept.error ? errorMessage(accept.error) : undefined} />
                <Button variant="primary" busy={accept.isPending} onClick={() => accept.mutate()}>
                  {info.data.kind === 'claim' ? 'Add to my account' : `Join ${info.data.clinic ?? 'care team'}`}
                </Button>
              </div>
            ) : (
              <WrongAccount name={user.email} hint="This invitation is for a different email address." />
            )
          ) : (
            <div className="cluster">
              <Button variant="primary" onClick={() => navigate(`/register?invite=${token}`)}>
                Create my account
              </Button>
              {info.data.kind !== 'staff' ? (
                <Button onClick={() => navigate(`/signin?next=/join/${token}`)}>I already have one</Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </AuthFrame>
  );
}

function WrongAccount({ name, hint }: { name: string; hint: string }) {
  const { signOut } = useAuth();
  return (
    <Notice title={`You are signed in as ${name}`} action={<Button onClick={() => void signOut()}>Sign out</Button>}>
      {hint} Sign out to continue with it.
    </Notice>
  );
}
