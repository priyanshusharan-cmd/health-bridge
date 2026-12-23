import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ENDED } from '../../components/idle';
import { Button, Field, FormError, Input, Notice } from '../../components/ui';
import { API_SITE, api, fieldError, generalError } from '../../lib/api';
import type { CodeStep, User } from '../../lib/types';
import { useTitle } from '../../lib/useTitle';
import { EnterCode, isStep, useAuthOptions, usePendingStep } from './Code';
import { AuthFrame } from './Frame';
import { DemoRoles } from './DemoRoles';
import { useSignedIn } from './useSignedIn';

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
      {API_SITE ? (
        <p className="xs muted">
          Back on this page after signing in? Your browser may block it here.{' '}
          <a href={`${API_SITE}/signin`}>Sign in at our other address</a>.
        </p>
      ) : null}
    </AuthFrame>
  );
}
