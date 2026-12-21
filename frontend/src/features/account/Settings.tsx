import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Dialog,
  Field,
  FormError,
  Input,
  PageHead,
  Segmented,
  Select,
  Skeleton,
  Tag,
} from '../../components/ui';
import { API, api, errorMessage, fieldError } from '../../lib/api';
import { ME, useAuth, useUser } from '../../lib/auth';
import { ago } from '../../lib/format';
import { keys, useAction, useLanguages, useSessions } from '../../lib/queries';
import { setTheme, storedTheme, type ThemeChoice } from '../../lib/theme';
import type { User } from '../../lib/types';
import { CareTeam } from '../patient/CareTeam';
import { WhoLooked } from '../patient/MyRecord';
import { SiteLinks } from '../site/SiteLinks';
import { SignInEmail } from './SignInEmail';
import { TwoStep } from './TwoStep';

function device(ua: string): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

export function Settings() {
  const user = useUser();
  return (
    <div className="stack-lg" style={{ maxWidth: 760 }}>
      <PageHead title="Settings" sub={user.email} />
      <Profile user={user} />
      <Appearance />
      <SignInEmail user={user} />
      <Security user={user} />
      <TwoStep />
      <Sessions />
      {user.role === 'patient' ? <CareTeam /> : null}
      {user.role === 'patient' ? <WhoLooked /> : null}
      {user.role === 'patient' ? <DownloadRecord user={user} /> : null}
      <DangerZone user={user} />
      <section className="section">
        <SiteLinks label="Help and policies" />
      </section>
    </div>
  );
}

function Profile({ user }: { user: User }) {
  const { setUser } = useAuth();
  const languages = useLanguages();
  const [form, setForm] = useState({
    name: user.name,
    phone: user.phone ?? '',
    date_of_birth: user.date_of_birth ?? '',
    sex: user.sex ?? 'unspecified',
    language: user.language,
    specialty: user.specialty ?? '',
  });
  const save = useAction(
    () => {
      const body: Record<string, unknown> = { name: form.name, phone: form.phone, language: form.language };
      if (user.role === 'patient') {
        body.sex = form.sex;
        body.date_of_birth = form.date_of_birth || null;
      } else body.specialty = form.specialty;
      return api.patch<User>('/me', body);
    },
    { success: 'Profile saved', onSuccess: (u) => setUser(u), invalidate: [ME] },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Profile</h2>
        {user.is_demo ? <Tag>Demo account</Tag> : null}
      </div>
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="form-row">
          <Field label="Full name" error={err('name')}>
            <Input value={form.name} onChange={set('name')} autoComplete="name" />
          </Field>
          <Field label="Phone" error={err('phone')}>
            <Input value={form.phone} onChange={set('phone')} autoComplete="tel" inputMode="tel" />
          </Field>
        </div>
        {user.role === 'patient' ? (
          <div className="form-row">
            <Field label="Date of birth" error={err('date_of_birth')}>
              <Input
                type="date"
                value={form.date_of_birth}
                onChange={set('date_of_birth')}
                max={new Date().toISOString().slice(0, 10)}
              />
            </Field>
            <Field label="Sex" error={err('sex')}>
              <Select value={form.sex} onChange={set('sex')}>
                <option value="unspecified">Prefer not to say</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </Select>
            </Field>
          </div>
        ) : user.role === 'clinician' ? (
          <Field label="Specialty" error={err('specialty')}>
            <Input value={form.specialty} onChange={set('specialty')} />
          </Field>
        ) : null}
        {user.role === 'patient' ? (
          <Field
            label="Preferred language for care instructions"
            hint="Your clinician writes and reviews every translation. The app is in English."
            error={err('language')}
          >
            <Select value={form.language} onChange={set('language')}>
              {(
                languages.data ?? [{ code: 'en', name: 'English', region: 'International', direction: 'ltr' as const }]
              ).map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <div className="form-actions">
          <Button type="submit" variant="primary" busy={save.isPending}>
            Save profile
          </Button>
        </div>
      </form>
    </section>
  );
}

function Appearance() {
  const [theme, setThemeState] = useState<ThemeChoice>(storedTheme());
  return (
    <section className="section">
      <div className="section-head">
        <h2>Appearance</h2>
      </div>
      <Segmented
        label="Theme"
        value={theme}
        onChange={(t) => {
          setTheme(t);
          setThemeState(t);
        }}
        options={[
          { value: 'light', label: 'Paper' },
          { value: 'dark', label: 'Ink' },
          { value: 'system', label: 'Match device' },
        ]}
      />
    </section>
  );
}

function Security({ user }: { user: User }) {
  const [form, setForm] = useState({ current_password: '', new_password: '' });
  const change = useAction(() => api.post('/me/password', form), {
    success: 'Password changed. Other devices were signed out.',
    invalidate: [keys.sessions],
    onSuccess: () => setForm({ current_password: '', new_password: '' }),
    quietError: true,
  });
  return (
    <section className="section">
      <div className="section-head">
        <h2>Password</h2>
      </div>
      {user.is_demo ? (
        <p className="muted">Demo accounts are shared, so the password cannot be changed.</p>
      ) : (
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate();
          }}
        >
          <FormError
            error={
              change.error && !fieldError(change.error, 'current_password') && !fieldError(change.error, 'new_password')
                ? errorMessage(change.error)
                : undefined
            }
          />
          <div className="form-row">
            <Field label="Current password" error={fieldError(change.error, 'current_password')}>
              <Input
                type="password"
                autoComplete="current-password"
                value={form.current_password}
                onChange={(e) => setForm((f) => ({ ...f, current_password: e.target.value }))}
              />
            </Field>
            <Field label="New password" error={fieldError(change.error, 'new_password')} hint="At least 10 characters.">
              <Input
                type="password"
                autoComplete="new-password"
                value={form.new_password}
                onChange={(e) => setForm((f) => ({ ...f, new_password: e.target.value }))}
              />
            </Field>
          </div>
          <div className="form-actions">
            <Button type="submit" busy={change.isPending} disabled={!form.current_password || !form.new_password}>
              Change password
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function Sessions() {
  const sessions = useSessions();
  const revoke = useAction((id: string) => api.del(`/me/sessions/${id}`), {
    success: 'Signed out of that device',
    invalidate: [keys.sessions],
  });
  const revokeOthers = useAction(() => api.post<{ ended: number }>('/me/sessions/revoke-others'), {
    success: (r) =>
      r.ended ? `Signed out of ${r.ended} other device${r.ended === 1 ? '' : 's'}` : 'No other devices were signed in',
    invalidate: [keys.sessions],
  });
  const others = (sessions.data ?? []).filter((s) => !s.current).length;
  return (
    <section className="section">
      <div className="section-head">
        <h2>Signed-in devices</h2>
        {others ? (
          <Button size="sm" busy={revokeOthers.isPending} onClick={() => revokeOthers.mutate()}>
            Sign out other devices
          </Button>
        ) : null}
      </div>
      {sessions.isPending ? <Skeleton lines={2} /> : null}
      <ul className="list">
        {(sessions.data ?? []).map((s) => (
          <li key={s.id} className="spread" style={{ padding: '12px 0' }}>
            <div>
              <div className="strong">
                {device(s.user_agent)} {s.current ? <Tag tone="ink">This device</Tag> : null}
              </div>
              <div className="small muted">
                Active {ago(s.last_seen_at)} · signed in {ago(s.created_at)}
              </div>
            </div>
            {!s.current ? (
              <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>
                Sign out
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DownloadRecord({ user }: { user: User }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>Your record</h2>
      </div>
      <p className="muted" style={{ maxWidth: '60ch', marginBottom: 16 }}>
        A copy of your details, medicines, readings, visits, instructions, bills and messages, as a data file. Original
        documents can be downloaded one by one under Records.
      </p>
      <a className="btn" href={`${API}/patients/${user.id}/export`} download="my-healthbridge-record.json">
        Download my record
      </a>
    </section>
  );
}

function DangerZone({ user }: { user: User }) {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const remove = useAction(() => api.del('/me', { password }), {
    quietError: true,
    onSuccess: () => {
      setUser(null);
      navigate('/signin', { replace: true });
    },
  });
  if (user.is_demo) return null;
  return (
    <section className="section">
      <div className="section-head">
        <h2>Delete account</h2>
      </div>
      <p className="muted" style={{ maxWidth: '60ch', marginBottom: 16 }}>
        {user.role === 'patient'
          ? 'This permanently deletes your login, visit details, uploaded records, readings, messages and appointments. Signed visit notes and invoices remain with your clinic as part of its records.'
          : 'This permanently closes your login, removes your opening hours and cancels your booked visits. Notes you signed remain with the clinic.'}
      </p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Delete account"
        description="Enter your password to confirm. This cannot be undone."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Keep my account</Button>
            <Button variant="danger" busy={remove.isPending} disabled={!password} onClick={() => remove.mutate()}>
              Delete permanently
            </Button>
          </>
        }
      >
        <Field label="Password" error={remove.error ? errorMessage(remove.error) : undefined}>
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      </Dialog>
    </section>
  );
}
