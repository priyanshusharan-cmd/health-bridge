import { useState } from 'react';
import { Share } from 'react-native';
import { day } from '@web/lib/format';
import type { Invitation } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { keys, useAction } from '@/lib/queries';
import { Button, FormError, Input, Sheet, Text } from '@/ui';

export function InviteSheet({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const invite = useAction(() => api.post<Invitation>('/invitations', { email, name }), {
    stale: [keys.invitations],
    quietError: true,
  });
  const made = invite.data;
  if (made)
    return (
      <Sheet
        title="Invitation ready"
        description={
          made.emailed
            ? 'An email is on its way. You can also share the link yourself.'
            : 'Share this link with the patient by SMS, WhatsApp or email.'
        }
        onClose={onClose}
        footer={<Button kind="main" title="Share link" onPress={() => void Share.share({ message: made.url ?? '' })} />}
      >
        <Text selectable>{made.url}</Text>
        <Text v="small" tone="mute">
          Works once, for {made.email}, until {day(made.expires_at)}.
        </Text>
      </Sheet>
    );
  return (
    <Sheet
      title="Invite a patient"
      description="They create an account with this email, then join your care list."
      onClose={onClose}
      footer={
        <Button
          kind="main"
          title="Create invitation"
          busy={invite.isPending}
          disabled={!email.trim()}
          onPress={() => invite.mutate()}
        />
      }
    >
      <FormError message={generalError(invite.error)} />
      <Input
        label="Patient’s email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        error={fieldError(invite.error, 'email')}
      />
      <Input
        label="Name (optional)"
        hint="Shown only in your list of invitations."
        value={name}
        onChangeText={setName}
        error={fieldError(invite.error, 'name')}
      />
    </Sheet>
  );
}
