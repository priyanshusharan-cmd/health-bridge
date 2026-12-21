import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Button, Field, FormError, Glyph, Input, Segmented } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { User } from '../../lib/types';

const DEMO_NOTE: Record<string, string> = {
  admin: 'Staff, prices, reports',
  clinician: 'Briefs, consultations, prescriptions',
  reception: 'Check-in, booking, payments',
  nurse: 'Measurements before the doctor',
  lab: 'Samples and results',
  patient: 'Their own visits, records and bills',
};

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

export function SignIn() {
  const done = useSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const demos = useQuery({ queryKey: ['demo-accounts'], queryFn: () => api.get<{ email: string; name: string; role: string; label: string; password: string }[]>('/demo-accounts'), staleTime: Infinity });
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
        <div className="stack" style={{ gap: 6, borderTop: '1px solid var(--rule)', paddingTop: 20 }}>
          <h3 className="label">Or walk through the demo clinic as</h3>
          <ul className="list demo-roles">
            {demos.data.map((d) => (
              <li key={d.email}>
                <button type="button" disabled={login.isPending} onClick={() => login.mutate({ email: d.email, password: d.password })}>
                  <span className="strong">{d.label}</span>
                  <span className="small muted">{DEMO_NOTE[d.role]}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="xs muted">Shared accounts with invented patients. Everything resets once a day.</p>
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
    queryFn: () => api.get<{ valid: boolean; kind: 'patient' | 'staff' | 'claim'; role: string | null; clinic: string | null; clinician: string; email: string; name: string }>(`/invitations/lookup/${invitation}`),
    enabled: !!invitation,
  });
  const [kind, setKind] = useState<'patient' | 'clinic'>('patient');
  const [form, setForm] = useState({ name: '', email: '', password: '', clinic_name: '', city: '', specialty: '' });
  const inviteData = invite.data?.valid ? invite.data : null;
  const email = inviteData ? inviteData.email : form.email;
  const register = useMutation({
    mutationFn: () => api.post<User>('/auth/register', { account_type: inviteData ? 'patient' : kind, ...form, name: form.name || inviteData?.name || '', email, invitation: inviteData ? invitation : '' }),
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
        <FormError error={formError} />
        <Field label={kind === 'clinic' && !inviteData ? 'Your name' : 'Full name'} error={err('name')}>
          <Input autoComplete="name" value={form.name || (inviteData?.name ?? '')} onChange={set('name')} disabled={inviteData?.kind === 'claim'} placeholder={kind === 'clinic' ? 'Dr. Anita Menon' : ''} />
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
    queryFn: () => api.get<{ valid: boolean; status?: string; kind: 'patient' | 'staff' | 'claim'; role: string | null; clinic: string | null; clinician: string; specialty: string; email: string; email_hint: string }>(`/invitations/lookup/${token}`),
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
            <h2>{info.data.kind === 'staff' ? `Join ${info.data.clinic}` : info.data.kind === 'claim' ? 'Your record is ready' : 'Join your care team'}</h2>
            <p>
              <b>{info.data.clinician}</b>
              {info.data.specialty ? `, ${info.data.specialty}` : ''}
              {info.data.clinic ? ` at ${info.data.clinic}` : ''} invited <b>{info.data.email_hint}</b> {info.data.kind === 'staff' ? `to work here as ${info.data.role?.toLowerCase()}.` : info.data.kind === 'claim' ? 'to see their visits, results and bills.' : 'to share visit details and records before appointments.'}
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
              <FormError error={`You are signed in as ${user.email}. Sign out and use the invited address to accept.`} />
            )
          ) : (
            <div className="cluster">
              <Button variant="primary" onClick={() => navigate(`/register?invite=${token}`)}>
                Create my account
              </Button>
              {info.data.kind === 'patient' ? <Button onClick={() => navigate(`/signin?next=/join/${token}`)}>I already have one</Button> : null}
            </div>
          )}
        </div>
      ) : null}
    </AuthFrame>
  );
}
