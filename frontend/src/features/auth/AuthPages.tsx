import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ENDED } from '../../components/idle';
import { Button, Check, Field, FormError, Input, Notice, Segmented } from '../../components/ui';
import { api, errorMessage, fieldError, generalError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { CodeStep, User } from '../../lib/types';
import { useTitle } from '../../lib/useTitle';
import { EnterCode, isStep, useAuthOptions, usePendingStep } from './Code';
import { AuthFrame } from './Frame';

const DEMO_NOTE: Record<string, string> = {
  admin: 'Staff, prices, reports',
  clinician: 'Briefs, consultations, prescriptions',
  reception: 'Check-in, booking, payments',
  nurse: 'Measurements before the doctor',
  lab: 'Samples and results',
  patient: 'Their own visits, records and bills',
};

/** Only ever continue to a page of this app: `//evil.example` is a valid address of another site. */
export function safeNext(next: string | null) {
  if (!next) return '/';
  const url = new URL(next, window.location.origin);
  return next.startsWith('/') && url.origin === window.location.origin ? url.pathname + url.search : '/';
}

function useSignedIn() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (user: User) => {
    setUser(user);
    navigate(safeNext(params.get('next')), { replace: true });
  };
}

/** Opens the shared demo clinic in one of its roles. There is no password to type or to publish. */
function DemoRoles({ onOpen }: { onOpen: (user: User) => void }) {
  const roles = useQuery({
    queryKey: ['demo-roles'],
    queryFn: () => api.get<{ role: string; label: string; name: string }[]>('/demo/roles'),
    staleTime: Infinity,
  });
  const open = useMutation({
    mutationFn: (role: string) => api.post<User>('/demo/session', { role }),
    onSuccess: (user) => {
      sessionStorage.removeItem(ENDED);
      onOpen(user);
    },
  });
  if (!roles.data?.length) return null;
  return (
    <section className="stack demo-section" aria-labelledby="demo-title">
      <h3 id="demo-title" className="label">
        Or open the demo clinic as
      </h3>
      <FormError error={generalError(open.error)} />
      <ul className="list demo-roles">
        {roles.data.map(({ role, label }) => (
          <li key={role}>
            <button type="button" disabled={open.isPending} onClick={() => open.mutate(role)}>
              <span className="strong">{label}</span>
              <span className="small muted">{DEMO_NOTE[role]}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="xs muted">Demo accounts are shared and hold sample patients only. The demo resets daily.</p>
    </section>
  );
}

export function SignIn() {
  useTitle('Sign in');
  const done = useSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const options = useAuthOptions();
  const { step, begin, restart } = usePendingStep('login');
  const [ended] = useState(() => sessionStorage.getItem(ENDED));
  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) => api.post<User | CodeStep>('/auth/login', body),
    onSuccess: (answer) => {
      sessionStorage.removeItem(ENDED);
      if (isStep(answer)) begin(answer);
      else done(answer);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password });
  };

  if (step)
    return (
      <AuthFrame>
        <EnterCode
          step={step}
          onDone={done}
          onRestart={() => {
            restart();
            setPassword('');
            login.reset();
          }}
        />
      </AuthFrame>
    );

  return (
    <AuthFrame>
      <div className="stack" style={{ gap: 6 }}>
        <h2>Sign in</h2>
        <p className="muted">
          New here? <Link to="/register">Create an account</Link>
        </p>
      </div>
      {ended && !login.error ? (
        <Notice tone="quiet" title="Session ended">
          You were signed out after {ended} minutes of inactivity to protect patient information.
        </Notice>
      ) : null}
      <form className="form-grid" onSubmit={submit} noValidate>
        <FormError error={generalError(login.error)} />
        <Field label="Email" error={fieldError(login.error, 'email')}>
          <Input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field label="Password" error={fieldError(login.error, 'password')}>
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" variant="primary" block busy={login.isPending}>
          Sign in
        </Button>
        {options.data?.password_reset ? (
          <Link className="small" to="/forgot">
            Forgot your password?
          </Link>
        ) : null}
      </form>
      <DemoRoles onOpen={done} />
    </AuthFrame>
  );
}

export function Register() {
  useTitle('Create an account');
  const done = useSignedIn();
  const [params] = useSearchParams();
  const invitation = params.get('invite') ?? '';
  const invite = useQuery({
    queryKey: ['invite', invitation],
    queryFn: () =>
      api.get<{
        valid: boolean;
        kind: 'patient' | 'staff' | 'claim';
        role: string | null;
        clinic: string | null;
        clinician: string;
        email: string;
        name: string;
      }>(`/invitations/lookup/${invitation}`),
    enabled: !!invitation,
  });
  const [kind, setKind] = useState<'patient' | 'clinic'>('patient');
  const [form, setForm] = useState({ name: '', email: '', password: '', clinic_name: '', city: '', specialty: '' });
  const [agreed, setAgreed] = useState(false);
  const inviteData = invite.data?.valid ? invite.data : null;
  const email = inviteData ? inviteData.email : form.email;
  const options = useAuthOptions();
  const { step, begin, restart } = usePendingStep('register');
  const register = useMutation({
    mutationFn: () =>
      api.post<User | CodeStep>('/auth/register', {
        account_type: inviteData ? 'patient' : kind,
        ...form,
        name: form.name || inviteData?.name || '',
        email,
        invitation: inviteData ? invitation : '',
        accepted_terms: agreed,
      }),
    onSuccess: (answer) => (isStep(answer) ? begin(answer) : done(answer)),
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k: string) => fieldError(register.error, k);
  if (step)
    return (
      <AuthFrame>
        <EnterCode
          step={step}
          onDone={done}
          onRestart={() => {
            restart();
            register.reset();
          }}
        />
      </AuthFrame>
    );
  if (options.data && !options.data.sign_up && !invitation)
    return (
      <AuthFrame>
        <div className="stack">
          <h2>Sign-up is closed</h2>
          <p className="muted">
            New accounts are confirmed by email, which is not available yet. The demo clinic is open in every role.
          </p>
          <Link className="btn btn-primary" to="/signin">
            Open the demo clinic
          </Link>
        </div>
      </AuthFrame>
    );

  return (
    <AuthFrame>
      <div className="stack" style={{ gap: 6 }}>
        <h2>Create an account</h2>
        {inviteData ? (
          <p className="muted">
            {inviteData.kind === 'staff'
              ? `${inviteData.clinician} invited you to ${inviteData.clinic} as ${inviteData.role?.toLowerCase()}.`
              : inviteData.kind === 'claim'
                ? `${inviteData.clinic} already has your record. Choose a password to see it.`
                : `${inviteData.clinician}${inviteData.clinic ? ` at ${inviteData.clinic}` : ''} invited you to share your records before your visit.`}
          </p>
        ) : (
          <p className="muted">
            Already have one? <Link to="/signin">Sign in</Link>
          </p>
        )}
      </div>
      {invitation && invite.data && !invite.data.valid ? (
        <FormError error="This invitation link has expired or was already used. You can still create an account and ask your clinic for a new link." />
      ) : null}
      <form
        className="form-grid"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          register.mutate();
        }}
      >
        {!inviteData ? (
          <Segmented
            label="Account type"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'patient', label: "I'm a patient" },
              { value: 'clinic', label: 'I run a clinic' },
            ]}
          />
        ) : null}
        <FormError error={generalError(register.error)} />
        <Field label={kind === 'clinic' && !inviteData ? 'Your name' : 'Full name'} error={err('name')}>
          <Input
            autoComplete="name"
            value={form.name || (inviteData?.name ?? '')}
            onChange={set('name')}
            disabled={inviteData?.kind === 'claim'}
            placeholder={kind === 'clinic' ? 'Dr. Anita Menon' : ''}
          />
        </Field>
        <Field label="Email" error={err('email')} hint={inviteData ? 'The address your clinic invited.' : undefined}>
          <Input type="email" autoComplete="email" value={email} onChange={set('email')} disabled={!!inviteData} />
        </Field>
        {kind === 'clinic' && !inviteData ? (
          <>
            <Field label="Clinic or hospital name" error={err('clinic_name')}>
              <Input value={form.clinic_name} onChange={set('clinic_name')} />
            </Field>
            <div className="form-row">
              <Field label="City" error={err('city')}>
                <Input value={form.city} onChange={set('city')} />
              </Field>
              <Field label="Specialty" error={err('specialty')}>
                <Input value={form.specialty} onChange={set('specialty')} placeholder="General medicine" />
              </Field>
            </div>
          </>
        ) : null}
        <Field
          label="Password"
          error={err('password')}
          hint="At least 10 characters. A short phrase is easy to remember."
        >
          <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <div className="stack" style={{ gap: 4 }}>
          <Check
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            label={
              <>
                I am 18 or older and agree to the{' '}
                <Link to="/terms" target="_blank">
                  Terms and Conditions
                </Link>{' '}
                and the{' '}
                <Link to="/privacy" target="_blank">
                  Privacy Policy
                </Link>
                .
              </>
            }
          />
          {err('accepted_terms') ? <span className="field-error">Please agree to continue.</span> : null}
        </div>
        <Button type="submit" variant="primary" block busy={register.isPending}>
          {kind === 'clinic' && !inviteData ? 'Create clinic account' : 'Create account'}
        </Button>
      </form>
    </AuthFrame>
  );
}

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
