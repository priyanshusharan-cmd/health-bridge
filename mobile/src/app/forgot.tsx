import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import type { CodeStep } from '@web/lib/types';
import { AuthPage } from '@/features/auth/AuthPage';
import { CodeInput, Resend, sentTo } from '@/features/auth/EnterCode';
import { ApiError, api, errorMessage, fieldError, generalError } from '@/lib/api';
import { Button, FormError, Input, LinkText, Row } from '@/ui';

const toSignIn = () => (router.canGoBack() ? router.back() : router.replace('/signin'));

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const ask = useMutation({ mutationFn: () => api.post<CodeStep>('/auth/forgot', { email: email.trim() }) });
  const reset = useMutation({ mutationFn: () => api.post('/auth/reset', { code, password }) });
  const over = reset.error instanceof ApiError && reset.error.code === 'code_expired';
  const restart = () => {
    ask.reset();
    reset.reset();
    setCode('');
    setPassword('');
  };

  if (reset.isSuccess)
    return (
      <AuthPage title="Password changed" intro="Every device was signed out. Sign in with your new password.">
        <Button kind="main" title="Sign in" onPress={toSignIn} />
      </AuthPage>
    );
  if (over)
    return (
      <AuthPage title="Code expired">
        <FormError message={errorMessage(reset.error)} />
        <Button kind="main" title="Start again" onPress={restart} />
      </AuthPage>
    );
  if (!ask.data)
    return (
      <AuthPage title="Forgot password" intro="Enter your email and we will send a code to set a new password.">
        <FormError message={generalError(ask.error)} />
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={fieldError(ask.error, 'email')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          autoFocus
        />
        <Button
          kind="main"
          title="Send the code"
          busy={ask.isPending}
          disabled={!email.trim()}
          onPress={() => ask.mutate()}
        />
        <LinkText title="Back to sign in" onPress={toSignIn} />
      </AuthPage>
    );
  return (
    <AuthPage
      title="Choose a new password"
      intro={
        ask.data.in_log
          ? sentTo(ask.data)
          : `If ${ask.data.to} has an account, a code is on its way to it. It works for 10 minutes.`
      }
    >
      <FormError message={generalError(reset.error)} />
      <CodeInput value={code} onChange={setCode} error={fieldError(reset.error, 'code')} />
      <Input
        label="New password"
        hint="At least 10 characters. A short phrase is easy to remember."
        value={password}
        onChangeText={setPassword}
        error={fieldError(reset.error, 'password')}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <Button
        kind="main"
        title="Change password"
        busy={reset.isPending}
        disabled={code.length < 6 || !password}
        onPress={() => reset.mutate()}
      />
      <Row apart wrap>
        <Resend step={ask.data} onSent={() => setCode('')} />
        <LinkText title="Use another email" onPress={restart} />
      </Row>
    </AuthPage>
  );
}
