import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button, Check, cx, Field, FormError, Input } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import type { CodeStep, User } from '../../lib/types';
import { AuthFrame } from './Frame';

export const isStep = (answer: User | CodeStep): answer is CodeStep => 'step' in answer;

/** Errors that belong to a field are shown there; anything else goes above the form. */
export function generalError(error: unknown): string | undefined {
  return error && !(error instanceof ApiError && Object.keys(error.fields).length) ? errorMessage(error) : undefined;
}

/** Six measures that fill as digits arrive. Underneath is one ordinary input, so pasting, phone autofill and screen readers work. */
export function CodeInput({
  value,
  onChange,
  invalid,
  ...rest
}: {
  value: string;
  onChange: (code: string) => void;
  invalid?: boolean;
  id?: string;
  'aria-describedby'?: string;
}) {
  return (
    <div className={cx('code', invalid && 'code-bad')}>
      <input
        {...rest}
        aria-invalid={invalid || undefined}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={12}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        autoFocus
      />
      <span className="code-cells" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <i key={i} className={cx(i < value.length && 'on', i === value.length && 'next')}>
            {value[i] ?? ''}
          </i>
        ))}
      </span>
    </div>
  );
}

function CodeField({ value, onChange, error }: { value: string; onChange: (code: string) => void; error?: string }) {
  return (
    <Field label="6-digit code" error={error}>
      <CodeInput value={value} onChange={onChange} invalid={!!error} />
    </Field>
  );
}

function Resend({ step, onSent }: { step: CodeStep; onSent: () => void }) {
  const [wait, setWait] = useState(step.resend_after);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const resend = useMutation({
    mutationFn: () => api.post<CodeStep>('/auth/code/resend'),
    onSuccess: () => {
      setWait(step.resend_after);
      onSent();
      toast.success('A new code is on its way. The old one no longer works.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return wait > 0 ? (
    <span className="small muted num">You can ask for another code in {wait} s</span>
  ) : (
    <button type="button" className="link-btn small" disabled={resend.isPending} onClick={() => resend.mutate()}>
      Send another code
    </button>
  );
}

function Where({ step }: { step: CodeStep }) {
  if (step.in_log)
    return <>No email service is set up on this computer, so the code for {step.to} is printed in the API log.</>;
  return <>We sent it to {step.to}. It works for 10 minutes.</>;
}

export function EnterCode({
  step,
  onDone,
  onRestart,
}: {
  step: CodeStep;
  onDone: (user: User) => void;
  onRestart: () => void;
}) {
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const enter = useMutation({
    mutationFn: (value: string) => api.post<User>('/auth/code', { code: value, remember }),
    onSuccess: onDone,
    onError: () => setCode(''),
  });
  const over = enter.error instanceof ApiError && enter.error.code === 'code_expired';
  const change = (next: string) => {
    setCode(next);
    if (!recovery && next.length === 6 && !enter.isPending) enter.mutate(next);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code) enter.mutate(code);
  };
  const wrong = fieldError(enter.error, 'code');

  return (
    <>
      <div className="stack" style={{ gap: 6 }}>
        <h2>
          {step.step === 'register'
            ? 'Confirm your email'
            : step.method === 'app'
              ? 'Open your authenticator'
              : 'Check your email'}
        </h2>
        <p className="muted">
          {step.method === 'app' ? (
            recovery ? (
              'Enter one of the recovery codes you saved. Each works once.'
            ) : (
              'Enter the code your authenticator app shows for HealthBridge.'
            )
          ) : (
            <Where step={step} />
          )}
        </p>
      </div>
      {over ? (
        <div className="stack">
          <FormError error={errorMessage(enter.error)} />
          <Button variant="primary" onClick={onRestart}>
            Start again
          </Button>
        </div>
      ) : (
        <form className="form-grid" onSubmit={submit} noValidate>
          <FormError error={generalError(enter.error)} />
          {recovery ? (
            <Field label="Recovery code" error={wrong}>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ABCDE-23456"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={14}
                autoFocus
              />
            </Field>
          ) : (
            <CodeField value={code} onChange={change} error={wrong} />
          )}
          {step.step === 'login' ? (
            <Check
              label="Do not ask on this device for 30 days"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
          ) : null}
          <Button
            type="submit"
            variant="primary"
            block
            busy={enter.isPending}
            disabled={code.replace('-', '').length < (recovery ? 10 : 6)}
          >
            {step.step === 'register' ? 'Create my account' : 'Sign in'}
          </Button>
          <div className="spread">
            {step.method === 'app' ? (
              <button
                type="button"
                className="link-btn small"
                onClick={() => {
                  setRecovery(!recovery);
                  setCode('');
                  enter.reset();
                }}
              >
                {recovery ? 'Use the app instead' : 'I do not have my phone'}
              </button>
            ) : (
              <Resend
                step={step}
                onSent={() => {
                  setCode('');
                  enter.reset();
                }}
              />
            )}
            <button type="button" className="link-btn small" onClick={onRestart}>
              {step.step === 'register' ? 'Change my details' : 'Use another account'}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [form, setForm] = useState({ code: '', password: '' });
  const [changed, setChanged] = useState(false);
  const ask = useMutation({ mutationFn: () => api.post<CodeStep>('/auth/forgot', { email }) });
  const reset = useMutation({ mutationFn: () => api.post('/auth/reset', form), onSuccess: () => setChanged(true) });
  const over = reset.error instanceof ApiError && reset.error.code === 'code_expired';
  const restart = () => {
    ask.reset();
    reset.reset();
    setForm({ code: '', password: '' });
  };

  if (changed)
    return (
      <AuthFrame>
        <div className="stack">
          <h2>Password changed</h2>
          <p className="muted">Every device was signed out. Sign in with your new password.</p>
          <Link className="btn btn-primary" to="/signin">
            Sign in
          </Link>
        </div>
      </AuthFrame>
    );

  return (
    <AuthFrame>
      <div className="stack" style={{ gap: 6 }}>
        <h2>{ask.data ? 'Choose a new password' : 'Forgot password'}</h2>
        <p className="muted">
          {ask.data ? (
            ask.data.in_log ? (
              <Where step={ask.data} />
            ) : (
              <>If {ask.data.to} has an account, a code is on its way to it. It works for 10 minutes.</>
            )
          ) : (
            'Enter your email and we will send a code to choose a new one.'
          )}
        </p>
      </div>
      {!ask.data ? (
        <form
          className="form-grid"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate();
          }}
        >
          <FormError error={generalError(ask.error)} />
          <Field label="Email" error={fieldError(ask.error, 'email')}>
            <Input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </Field>
          <Button type="submit" variant="primary" block busy={ask.isPending}>
            Send the code
          </Button>
          <Link className="small" to="/signin">
            Back to sign in
          </Link>
        </form>
      ) : over ? (
        <div className="stack">
          <FormError error={errorMessage(reset.error)} />
          <Button variant="primary" onClick={restart}>
            Start again
          </Button>
        </div>
      ) : (
        <form
          className="form-grid"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            reset.mutate();
          }}
        >
          <FormError error={generalError(reset.error)} />
          <CodeField
            value={form.code}
            onChange={(code) => setForm((f) => ({ ...f, code }))}
            error={fieldError(reset.error, 'code')}
          />
          <Field
            label="New password"
            error={fieldError(reset.error, 'password')}
            hint="At least 10 characters. A short sentence works well."
          >
            <Input
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            block
            busy={reset.isPending}
            disabled={form.code.length < 6 || !form.password}
          >
            Change password
          </Button>
          <div className="spread">
            <Resend step={ask.data} onSent={() => setForm((f) => ({ ...f, code: '' }))} />
            <button type="button" className="link-btn small" onClick={restart}>
              Use another email
            </button>
          </div>
        </form>
      )}
    </AuthFrame>
  );
}

/** What this site can do: without an email service, open sign-up and password reset are off. */
export function useAuthOptions() {
  return useQuery({
    queryKey: ['auth-options'],
    queryFn: () => api.get<{ sign_up: boolean; password_reset: boolean }>('/auth/options'),
    staleTime: Infinity,
  });
}

/** Reloading the page while a code is on its way must not lose the place. */
export function usePendingStep(kind: CodeStep['step']) {
  const pending = useQuery({
    queryKey: ['auth-code'],
    queryFn: () => api.get<CodeStep | null>('/auth/code'),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [step, setStep] = useState<CodeStep | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const found = pending.data?.step === kind && !dismissed ? pending.data : null;
  return {
    step: step ?? found,
    begin: (s: CodeStep) => {
      setDismissed(true);
      setStep(s);
    },
    restart: () => {
      setDismissed(true);
      setStep(null);
    },
  };
}
