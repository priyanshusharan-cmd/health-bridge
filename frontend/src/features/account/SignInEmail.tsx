import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, Field, FormError, Input } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError, generalError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { CodeStep, User } from '../../lib/types';
import { CodeField, Resend, Where } from '../auth/Code';

/** The address someone signs in with. It changes only after they enter a code sent to the new one. */
export function SignInEmail({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Sign-in email</h2>
        {user.is_demo ? null : (
          <Button size="sm" onClick={() => setOpen(true)}>
            Change
          </Button>
        )}
      </div>
      <p style={{ overflowWrap: 'anywhere' }}>{user.email}</p>
      {user.is_demo ? <p className="muted">Demo accounts are shared, so the email cannot be changed.</p> : null}
      {open ? <ChangeEmail onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

function ChangeEmail({ onClose }: { onClose: () => void }) {
  const { setUser } = useAuth();
  const [form, setForm] = useState({ email: '', password: '' });
  const [code, setCode] = useState('');
  const ask = useMutation({ mutationFn: () => api.post<CodeStep>('/auth/email', form) });
  const confirm = useMutation({
    mutationFn: () => api.post<User>('/auth/email/confirm', { code }),
    onSuccess: (updated) => {
      setUser(updated);
      toast.success(`You now sign in with ${updated.email}. Other devices were signed out.`);
      onClose();
    },
    onError: () => setCode(''),
  });
  const over = confirm.error instanceof ApiError && ['code_expired', 'email_taken'].includes(confirm.error.code ?? '');
  const restart = () => {
    ask.reset();
    confirm.reset();
    setCode('');
  };
  const step = ask.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={step ? 'Confirm the new address' : 'Change sign-in email'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {over ? (
            <Button variant="primary" onClick={restart}>
              Start again
            </Button>
          ) : (
            <Button
              variant="primary"
              type="submit"
              form="change-email"
              busy={ask.isPending || confirm.isPending}
              disabled={step ? code.length < 6 : !form.email || !form.password}
            >
              {step ? 'Change email' : 'Send the code'}
            </Button>
          )}
        </>
      }
    >
      <form
        id="change-email"
        className="form-grid"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step) confirm.mutate();
          else ask.mutate();
        }}
      >
        {over ? (
          <FormError error={errorMessage(confirm.error)} />
        ) : step ? (
          <>
            <p className="muted">
              <Where step={step} />
            </p>
            <FormError error={generalError(confirm.error)} />
            <CodeField value={code} onChange={setCode} error={fieldError(confirm.error, 'code')} />
            <Resend
              step={step}
              onSent={() => {
                setCode('');
                confirm.reset();
              }}
            />
          </>
        ) : (
          <>
            <FormError error={generalError(ask.error)} />
            <Field
              label="New email"
              hint="We will send a 6-digit code to this address."
              error={fieldError(ask.error, 'email')}
            >
              <Input
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </Field>
            <Field label="Your password" error={fieldError(ask.error, 'password')}>
              <Input
                type="password"
                autoComplete="current-password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
            </Field>
          </>
        )}
      </form>
    </Dialog>
  );
}
