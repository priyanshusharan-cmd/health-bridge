import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { CodeStep, User } from '@web/lib/types';
import { ApiError, api, errorMessage, fieldError, generalError } from '@/lib/api';
import { Button, Check, FormError, Input, LinkText, Row, Stack, Text, toast } from '@/ui';
import { AuthPage } from './AuthPage';

export const isStep = (answer: User | CodeStep): answer is CodeStep => 'step' in answer;

const CODE_LENGTH = 6;
const RECOVERY_LENGTH = 10;

export function sentTo(step: CodeStep): string {
  return step.in_log
    ? `No email service is set up on this server, so the code for ${step.to} is printed in the API log.`
    : `We sent it to ${step.to}. It works for 10 minutes.`;
}

export function CodeInput({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (code: string) => void;
  error?: string;
}) {
  return (
    <Input
      label="6-digit code"
      value={value}
      onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
      error={error}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      autoFocus
      style={{ fontSize: 26, letterSpacing: 12, fontVariant: ['tabular-nums'] }}
    />
  );
}

export function Resend({ step, onSent }: { step: CodeStep; onSent: () => void }) {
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
      toast.success('A new code has been sent. The previous code no longer works.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return wait > 0 ? (
    <Text v="small" tone="mute">
      You can ask for another code in {wait} s
    </Text>
  ) : (
    <LinkText title="Send another code" disabled={resend.isPending} onPress={() => resend.mutate()} />
  );
}

/** The second half of signing in: a code by email, from an authenticator app, or a saved recovery code. */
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
  const wrong = fieldError(enter.error, 'code');
  const startOver = (next: boolean) => {
    setRecovery(next);
    setCode('');
    enter.reset();
  };

  if (over)
    return (
      <AuthPage title="Code expired">
        <FormError message={errorMessage(enter.error)} />
        <Button kind="main" title="Start again" onPress={onRestart} />
      </AuthPage>
    );

  const app = step.method === 'app';
  return (
    <AuthPage
      title={recovery ? 'Use a recovery code' : app ? 'Open your authenticator' : 'Check your email'}
      intro={
        recovery
          ? 'Enter one of the codes you saved when you set up two-step sign-in. Each works once.'
          : app
            ? 'Enter the 6-digit code shown for HealthBridge in your authenticator app.'
            : sentTo(step)
      }
    >
      <FormError message={generalError(enter.error)} />
      {recovery ? (
        <Input
          label="Recovery code"
          value={code}
          onChangeText={(text) => setCode(text.toUpperCase())}
          error={wrong}
          placeholder="ABCDE-23456"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={14}
          autoFocus
        />
      ) : (
        <CodeInput
          value={code}
          error={wrong}
          onChange={(next) => {
            setCode(next);
            if (next.length === CODE_LENGTH && !enter.isPending) enter.mutate(next);
          }}
        />
      )}
      <Check label="Do not ask on this phone for 30 days" checked={remember} onChange={setRemember} />
      <Button
        kind="main"
        title="Sign in"
        busy={enter.isPending}
        disabled={code.replace('-', '').length < (recovery ? RECOVERY_LENGTH : CODE_LENGTH)}
        onPress={() => enter.mutate(code)}
      />
      <Stack>
        <Row apart wrap>
          {app ? (
            <LinkText
              title={recovery ? 'Use the app instead' : 'I cannot open my authenticator'}
              onPress={() => startOver(!recovery)}
            />
          ) : (
            <Resend step={step} onSent={() => startOver(false)} />
          )}
          <LinkText title="Use another account" onPress={onRestart} />
        </Row>
      </Stack>
    </AuthPage>
  );
}
