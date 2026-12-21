import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Button, Field, FormError, Glyph, Input, Segmented } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { User } from '../../lib/types';

const STEPS: { label: string; who: string; fill: string; len: number }[] = [
  { label: 'Visit details', who: 'Patient, in their words', fill: 'fill-done', len: 54 },
  { label: 'Records', who: 'Reports, scans, prescriptions', fill: 'fill-done', len: 84 },
  { label: 'Brief', who: 'Every line cites its source', fill: 'fill-you', len: 66 },
  { label: 'Review', who: 'Clinician confirms conflicts', fill: 'fill-clash', len: 44 },
  { label: 'Instructions', who: 'Back to the patient, versioned', fill: 'fill-wait', len: 72 },
];

function ScoreArt() {
  return (
    <div className="score-art" aria-hidden="true" style={{ position: 'relative', alignSelf: 'flex-end', marginTop: 8, height: 470, width: 300, flex: 'none', display: 'flex', gap: 22 }}>
      <div style={{ position: 'relative', width: 26, borderInline: '1.2px solid var(--ink)' }}>
        {STEPS.map((s, i) => {
          const top = STEPS.slice(0, i).reduce((n, x) => n + x.len + 26, 30);
          return <i key={s.label} className={s.fill} style={{ position: 'absolute', left: 4, right: 4, top, height: s.len, border: `1.2px solid ${s.fill === 'fill-clash' ? 'var(--clash)' : 'var(--ink)'}` }} />;
        })}
        <div style={{ position: 'absolute', left: -36, width: 330, top: 326, height: 22, background: 'var(--band)', zIndex: -1 }} />
      </div>
      <div style={{ position: 'relative', flex: 1 }}>
        {STEPS.map((s, i) => {
          const top = STEPS.slice(0, i).reduce((n, x) => n + x.len + 26, 30);
          return (
            <div key={s.label} style={{ position: 'absolute', top, left: 0 }}>
              <div className="label">{s.label}</div>
              <div className="xs muted">{s.who}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-score">
        <Link to="/signin" className="wordmark" style={{ padding: 0 }}>
          <Glyph />
          <b>HEALTHBRIDGE</b>
        </Link>
        <ScoreArt />
        <h1 className="auth-title">
          A clearer
          <br />
          path to care.
        </h1>
        <p className="auth-lede">
          Your story, your reports and your questions reach the clinician as one brief, with every line traced to its source. What they decide comes back to you, in your language.
        </p>
      </section>
      <section className="auth-form">{children}</section>
    </div>
  );
}

function useSignedIn() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (user: User) => {
    setUser(user);
    navigate(params.get('next') || '/', { replace: true });
  };
}

export function SignIn() {
  const done = useSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const demos = useQuery({ queryKey: ['demo-accounts'], queryFn: () => api.get<{ email: string; name: string; role: string; password: string }[]>('/demo-accounts'), staleTime: Infinity });
  const login = useMutation({ mutationFn: (body: { email: string; password: string }) => api.post<User>('/auth/login', body), onSuccess: done });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password });
  };
  const formError = login.error && !(login.error instanceof ApiError && Object.keys(login.error.fields).length) ? errorMessage(login.error) : undefined;

  return (
    <AuthFrame>
      <div className="stack" style={{ gap: 6 }}>
        <h2>Sign in</h2>
        <p className="muted">
          New here? <Link to="/register">Create an account</Link>
        </p>
      </div>
      <form className="form-grid" onSubmit={submit} noValidate>
        <FormError error={formError} />
        <Field label="Email" error={fieldError(login.error, 'email')}>
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label="Password" error={fieldError(login.error, 'password')}>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" block busy={login.isPending}>
          Sign in
        </Button>
      </form>
      {demos.data?.length ? (
        <div className="stack" style={{ gap: 10, borderTop: '1px solid var(--rule)', paddingTop: 20 }}>
          <span className="label muted">Explore the demo clinic</span>
          <div className="cluster">
            {demos.data
              .slice()
              .sort((a) => (a.role === 'clinician' ? -1 : 1))
              .map((d) => (
                <Button key={d.email} size="sm" disabled={login.isPending} onClick={() => login.mutate({ email: d.email, password: d.password })}>
                  {d.role === 'clinician' ? `Clinician · ${d.name}` : `Patient · ${d.name}`}
                </Button>
              ))}
          </div>
          <p className="xs muted">Shared demo accounts with fictional patients. Anyone can see changes you make there.</p>
        </div>
      ) : null}
    </AuthFrame>
  );
}

export function Register() {
  const done = useSignedIn();
  const [params] = useSearchParams();
  const invitation = params.get('invite') ?? '';
  const invite = useQuery({
    queryKey: ['invite', invitation],
    queryFn: () => api.get<{ valid: boolean; clinic: string | null; clinician: string; email: string; name: string }>(`/invitations/lookup/${invitation}`),
    enabled: !!invitation,
  });
  const [kind, setKind] = useState<'patient' | 'clinic'>('patient');
  const [form, setForm] = useState({ name: '', email: '', password: '', clinic_name: '', city: '', specialty: '' });
  const inviteData = invite.data?.valid ? invite.data : null;
  const email = inviteData ? inviteData.email : form.email;
  const register = useMutation({
    mutationFn: () => api.post<User>('/auth/register', { account_type: inviteData ? 'patient' : kind, ...form, email, invitation: inviteData ? invitation : '' }),
    onSuccess: done,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k: string) => fieldError(register.error, k);
  const formError = register.error && !(register.error instanceof ApiError && Object.keys(register.error.fields).length) ? errorMessage(register.error) : undefined;

  return (
    <AuthFrame>
      <div className="stack" style={{ gap: 6 }}>
        <h2>Create an account</h2>
        {inviteData ? (
          <p className="muted">
            {inviteData.clinician}
            {inviteData.clinic ? ` at ${inviteData.clinic}` : ''} invited you to share your records before your visit.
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
        <FormError error={formError} />
        <Field label={kind === 'clinic' && !inviteData ? 'Your name' : 'Full name'} error={err('name')}>
          <Input autoComplete="name" value={form.name} onChange={set('name')} placeholder={kind === 'clinic' ? 'Dr. Anita Menon' : ''} />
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
        <Field label="Password" error={err('password')} hint="At least 10 characters. A short sentence works well.">
          <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <Button type="submit" variant="primary" block busy={register.isPending}>
          {kind === 'clinic' && !inviteData ? 'Create clinic account' : 'Create account'}
        </Button>
        <p className="xs muted">Clinic accounts are not yet verified against a medical register. Use HealthBridge alongside your existing records.</p>
      </form>
    </AuthFrame>
  );
}

export function Join() {
  const { token = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const info = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api.get<{ valid: boolean; status?: string; clinic: string | null; clinician: string; specialty: string; email: string; email_hint: string }>(`/invitations/lookup/${token}`),
  });
  const accept = useMutation({ mutationFn: () => api.post('/invitations/accept', { token }), onSuccess: () => navigate('/', { replace: true }) });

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
            <h2>Join your care team</h2>
            <p>
              <b>{info.data.clinician}</b>
              {info.data.specialty ? `, ${info.data.specialty}` : ''}
              {info.data.clinic ? ` at ${info.data.clinic}` : ''} invited <b>{info.data.email_hint}</b> to share visit details and records before appointments.
            </p>
          </div>
          {user ? (
            user.email === info.data.email ? (
              <div className="stack">
                <FormError error={accept.error ? errorMessage(accept.error) : undefined} />
                <Button variant="primary" busy={accept.isPending} onClick={() => accept.mutate()}>
                  Join {info.data.clinic ?? 'care team'}
                </Button>
              </div>
            ) : (
              <FormError error={`You are signed in as ${user.email}. Sign out and use the invited address to accept.`} />
            )
          ) : (
            <div className="cluster">
              <Button variant="primary" onClick={() => navigate(`/register?invite=${token}`)}>
                Create my account
              </Button>
              <Button onClick={() => navigate(`/signin?next=/join/${token}`)}>I already have one</Button>
            </div>
          )}
        </div>
      ) : null}
    </AuthFrame>
  );
}
