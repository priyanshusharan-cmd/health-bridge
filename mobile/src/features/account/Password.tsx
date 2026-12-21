import { useState } from 'react';
import { api, fieldError, generalError } from '@/lib/api';
import { keys, useAction } from '@/lib/queries';
import { Button, FormError, Input, Sheet } from '@/ui';

export function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const change = useAction(() => api.post('/me/password', { current_password: current, new_password: next }), {
    success: 'Password changed. Other devices were signed out.',
    stale: [keys.sessions],
    onSuccess: onClose,
    quietError: true,
  });
  return (
    <Sheet
      title="Change password"
      onClose={onClose}
      footer={
        <Button
          kind="main"
          title="Change password"
          busy={change.isPending}
          disabled={!current || !next}
          onPress={() => change.mutate()}
        />
      }
    >
      <FormError message={generalError(change.error)} />
      <Input
        label="Current password"
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        value={current}
        onChangeText={setCurrent}
        error={fieldError(change.error, 'current_password')}
      />
      <Input
        label="New password"
        hint="At least 10 characters."
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        value={next}
        onChangeText={setNext}
        error={fieldError(change.error, 'new_password')}
      />
    </Sheet>
  );
}
