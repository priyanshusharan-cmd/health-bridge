import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Check, Field, FormError, Input, Segmented } from '../../components/ui';
import { api, fieldError, generalError } from '../../lib/api';
import type { CodeStep, User } from '../../lib/types';
import { useTitle } from '../../lib/useTitle';
import { EnterCode, isStep, useAuthOptions, usePendingStep } from './Code';
import { AuthFrame } from './Frame';
import { useSignedIn } from './useSignedIn';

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
