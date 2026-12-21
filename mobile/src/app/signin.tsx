import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import type { CodeStep, User } from '@web/lib/types';
import { AuthPage } from '@/features/auth/AuthPage';
import { DemoRoles } from '@/features/auth/DemoRoles';
import { EnterCode, isStep } from '@/features/auth/EnterCode';
import { api, fieldError, generalError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button, FormError, Input, LinkText, Stack, type InputRef } from '@/ui';

export default function SignIn() {
  const { signedIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<CodeStep | null>(null);
  const secret = useRef<InputRef>(null);
  const options = useQuery({
    queryKey: ['auth-options'],
    queryFn: () => api.get<{ sign_up: boolean; password_reset: boolean }>('/auth/options'),
    staleTime: Infinity,
  });
  const login = useMutation({
    mutationFn: () => api.post<User | CodeStep>('/auth/login', { email: email.trim(), password }),
    onSuccess: (answer) => {
      setPassword('');
      if (isStep(answer)) setStep(answer);
      else signedIn(answer);
    },
  });

  if (step)
    return (
      <EnterCode
        step={step}
        onDone={signedIn}
        onRestart={() => {
          setStep(null);
          login.reset();
        }}
      />
    );

  return (
    <AuthPage title="Sign in" intro="Use the same email and password as on the website.">
      <Stack gap="lg">
        <FormError message={generalError(login.error)} />
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={fieldError(login.error, 'email')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="username"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => secret.current?.focus()}
        />
        <Input
          ref={secret}
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={fieldError(login.error, 'password')}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => login.mutate()}
        />
        <Button
          kind="main"
          title="Sign in"
          busy={login.isPending}
          disabled={!email.trim() || !password}
          onPress={() => login.mutate()}
        />
        {options.data?.password_reset ? (
          <LinkText title="Forgot your password?" onPress={() => router.push('/forgot')} />
        ) : null}
      </Stack>
      <DemoRoles onOpen={signedIn} />
    </AuthPage>
  );
}
