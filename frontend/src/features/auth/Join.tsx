import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { Button, FormError } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useTitle } from '../../lib/useTitle';
import { AuthFrame } from './Frame';

export function Join() {
  useTitle('Invitation');
  const { token = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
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
    onSuccess: () => navigate('/', { replace: true }),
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
                ? `to work here as ${info.data.role?.toLowerCase()}.`
                : info.data.kind === 'claim'
                  ? 'to see their visits, results and bills.'
                  : 'to share visit details and records before appointments.'}
            </p>
          </div>
          {user && info.data.kind !== 'patient' ? (
            <FormError error={`You are signed in as ${user.name}. Sign out, then open this link again.`} />
          ) : user ? (
            user.email === info.data.email ? (
              <div className="stack">
                <FormError error={accept.error ? errorMessage(accept.error) : undefined} />
                <Button variant="primary" busy={accept.isPending} onClick={() => accept.mutate()}>
                  Join {info.data.clinic ?? 'care team'}
                </Button>
              </div>
            ) : (
              <FormError
                error={`You are signed in as ${user.email}. Sign out and use the invited address to accept.`}
              />
            )
          ) : (
            <div className="cluster">
              <Button variant="primary" onClick={() => navigate(`/register?invite=${token}`)}>
                Create my account
              </Button>
              {info.data.kind === 'patient' ? (
                <Button onClick={() => navigate(`/signin?next=/join/${token}`)}>I already have one</Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </AuthFrame>
  );
}
