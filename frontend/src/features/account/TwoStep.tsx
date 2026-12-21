import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { encode } from 'uqr';
import { Button, Check, Dialog, Field, FormError, Input, Skeleton } from '../../components/ui';
import { api, ApiError, fieldError, generalError } from '../../lib/api';
import { ME, useAuth, useUser } from '../../lib/auth';
import { day } from '../../lib/format';
import { keys, useAction } from '../../lib/queries';
import { CodeInput } from '../auth/Code';
import { AuthFrame } from '../auth/Frame';

interface Status {
  on: boolean;
  enabled_at: string | null;
  recovery_left: number;
  required: boolean;
}

/** Drawn here, so the secret never leaves the page. Always dark on white: scanners fail on inverted codes. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 3 });
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code for your authenticator app"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const text = codes.join('\n');
  const download = () => {
    const url = URL.createObjectURL(
      new Blob(
        [`HealthBridge recovery codes\nEach code can be used once, when your phone is not available.\n\n${text}\n`],
        {
          type: 'text/plain',
        },
      ),
    );
    Object.assign(document.createElement('a'), { href: url, download: 'healthbridge-recovery-codes.txt' }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="form-grid">
      <p>
        If you lose your phone, one of these lets you in. Each works once. They are shown only now, so keep them
        somewhere safe and away from this device.
      </p>
      <ol className="recovery num">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="cluster">
        <Button size="sm" onClick={download}>
          Download
        </Button>
        <Button
          size="sm"
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => toast.success('Codes copied'),
              () => toast.error('Select the codes and copy them'),
            )
          }
        >
          Copy
        </Button>
      </div>
      <Check label="I have saved these codes" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
      <Button variant="primary" block disabled={!saved} onClick={onDone}>
        Done
      </Button>
    </div>
  );
}

export function SetUp({ onCodes, onDone }: { onCodes?: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const begin = useAction(() => api.post<{ secret: string; uri: string }>('/me/two-step/begin', { password }), {
    quietError: true,
  });
  const enable = useAction(
    (value: string) => api.post<{ recovery_codes: string[] }>('/me/two-step/enable', { code: value }),
    {
      quietError: true,
      invalidate: [['two-step'], keys.sessions],
      onSuccess: () => onCodes?.(),
    },
  );
  const askPassword = begin.error instanceof ApiError && !!begin.error.fields.password;

  if (enable.data) return <RecoveryCodes codes={enable.data.recovery_codes} onDone={onDone} />;
  if (!begin.data)
    return (
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          begin.mutate();
        }}
      >
        <p>
          After your password, sign-in will ask for a 6-digit code from an app on your phone. Someone who learns your
          password still cannot get in.
        </p>
        <p className="muted small">
          Any authenticator app works, such as Google Authenticator, Microsoft Authenticator or 1Password.
        </p>
        <FormError error={generalError(begin.error)} />
        {askPassword ? (
          <Field label="Your password" error={fieldError(begin.error, 'password')}>
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </Field>
        ) : null}
        <Button type="submit" variant="primary" block busy={begin.isPending}>
          Continue
        </Button>
      </form>
    );

  const wrong = fieldError(enable.error, 'code');
  return (
    <form
      className="form-grid"
      onSubmit={(e) => {
        e.preventDefault();
        enable.mutate(code);
      }}
    >
      <div className="qr-row">
        <QrCode text={begin.data.uri} />
        <div className="stack" style={{ gap: 8 }}>
          <p>Scan this with your authenticator app.</p>
          <p className="small muted">
            On this phone already? <a href={begin.data.uri}>Open the app</a>, or type this key into it:
          </p>
          <code className="setup-key">{begin.data.secret.match(/.{1,4}/g)?.join(' ')}</code>
        </div>
      </div>
      <FormError error={generalError(enable.error)} />
      <Field label="Code the app shows" error={wrong}>
        <CodeInput
          value={code}
          invalid={!!wrong}
          onChange={(next) => {
            setCode(next);
            if (next.length === 6 && !enable.isPending) enable.mutate(next);
          }}
        />
      </Field>
      <Button type="submit" variant="primary" block busy={enable.isPending} disabled={code.length < 6}>
        Turn on two-step sign-in
      </Button>
    </form>
  );
}

/** Shown in place of the app while a clinic asks for two-step sign-in and this person has not set it up. */
export function SetUpRequired({ onCodes, onDone }: { onCodes: () => void; onDone: () => void }) {
  const user = useUser();
  const { signOut } = useAuth();
  const [started, setStarted] = useState(false);
  return (
    <AuthFrame>
      <div className="stack" style={{ gap: 6 }}>
        <h2>{started ? 'Save your codes' : 'Protect your account'}</h2>
        {started ? null : (
          <p className="muted">
            {user.organization?.name} asks everyone on staff to use two-step sign-in, because patient records are behind
            it.
          </p>
        )}
      </div>
      <SetUp
        onCodes={() => {
          setStarted(true);
          onCodes();
        }}
        onDone={onDone}
      />
      {started ? null : (
        <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => signOut()}>
          Sign out
        </button>
      )}
    </AuthFrame>
  );
}

function Confirm({
  title,
  note,
  action,
  danger,
  path,
  onClose,
  onDone,
}: {
  title: string;
  note: string;
  action: string;
  danger?: boolean;
  path: string;
  onClose: () => void;
  onDone: (r: { recovery_codes?: string[] }) => void;
}) {
  const [form, setForm] = useState({ password: '', code: '' });
  const go = useAction(() => api.post<{ recovery_codes?: string[] }>(path, form), {
    quietError: true,
    invalidate: [['two-step'], ME, keys.sessions],
    onSuccess: onDone,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={note}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            busy={go.isPending}
            disabled={!form.password || form.code.length < 6}
            onClick={() => go.mutate()}
          >
            {action}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={generalError(go.error)} />
        <Field label="Password" error={fieldError(go.error, 'password')}>
          <Input
            type="password"
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            autoFocus
          />
        </Field>
        <Field label="App code or recovery code" error={fieldError(go.error, 'code')}>
          <Input
            value={form.code}
            autoComplete="one-time-code"
            maxLength={14}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
          />
        </Field>
      </div>
    </Dialog>
  );
}

export function TwoStep() {
  const user = useUser();
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['two-step'],
    queryFn: () => api.get<Status>('/me/two-step'),
    enabled: !user.is_demo,
  });
  const [open, setOpen] = useState<'setup' | 'codes' | 'off' | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = () => {
    setOpen(null);
    setCodes(null);
  };
  const s = status.data;
  return (
    <section className="section">
      <div className="section-head">
        <h2>Two-step sign-in</h2>
        {s && !s.on ? (
          <Button size="sm" variant="primary" onClick={() => setOpen('setup')}>
            Set up
          </Button>
        ) : null}
      </div>
      {user.is_demo ? (
        <p className="muted">Two-step sign-in is unavailable for demo accounts, because they are shared.</p>
      ) : null}
      {status.isPending && !user.is_demo ? <Skeleton lines={2} /> : null}
      {s && !s.on ? (
        <p className="muted" style={{ maxWidth: '60ch' }}>
          Off. When on, sign-in asks for a code from your phone as well as your password.
        </p>
      ) : null}
      {s?.on ? (
        <div className="stack">
          <p style={{ maxWidth: '60ch' }}>
            On since {day(s.enabled_at!)}.{' '}
            {s.recovery_left
              ? `${s.recovery_left} recovery ${s.recovery_left === 1 ? 'code' : 'codes'} left.`
              : 'No recovery codes left: make new ones now.'}
            {s.required ? ' Your clinic requires it.' : ''}
          </p>
          <div className="cluster">
            <Button size="sm" onClick={() => setOpen('codes')}>
              New recovery codes
            </Button>
            {!s.required ? (
              <Button size="sm" variant="ghost" onClick={() => setOpen('off')}>
                Turn off
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      <Dialog open={open === 'setup'} onOpenChange={(o) => !o && close()} title="Set up two-step sign-in">
        {open === 'setup' ? (
          <SetUp
            onDone={() => {
              close();
              qc.invalidateQueries({ queryKey: ME });
              toast.success('Two-step sign-in is on');
            }}
          />
        ) : null}
      </Dialog>
      {open === 'codes' && !codes ? (
        <Confirm
          title="New recovery codes"
          note="The old codes stop working."
          action="Make new codes"
          path="/me/two-step/recovery-codes"
          onClose={close}
          onDone={(r) => setCodes(r.recovery_codes ?? [])}
        />
      ) : null}
      <Dialog open={!!codes} onOpenChange={(o) => !o && close()} title="Save your recovery codes">
        {codes ? <RecoveryCodes codes={codes} onDone={close} /> : null}
      </Dialog>
      {open === 'off' ? (
        <Confirm
          title="Turn off two-step sign-in"
          note="Your password alone will be enough on devices you use often."
          action="Turn off"
          danger
          path="/me/two-step/disable"
          onClose={close}
          onDone={() => {
            close();
            toast.success('Two-step sign-in is off');
          }}
        />
      ) : null}
    </section>
  );
}
