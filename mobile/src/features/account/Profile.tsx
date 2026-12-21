import { useState } from 'react';
import type { User } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { useAuth, useUser } from '@/lib/auth';
import { useAction, useLanguages } from '@/lib/queries';
import { Button, DateField, FormError, Input, Picker, Sheet } from '@/ui';

const SEX = [
  { value: 'unspecified', label: 'Prefer not to say' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];

export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const user = useUser();
  const { signedIn } = useAuth();
  const languages = useLanguages();
  const patient = user.role === 'patient';
  const [form, setForm] = useState({
    name: user.name,
    phone: user.phone ?? '',
    date_of_birth: user.date_of_birth ?? '',
    sex: user.sex ?? 'unspecified',
    language: user.language,
    specialty: user.specialty ?? '',
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const save = useAction(
    () => {
      const { name, phone, language, sex, date_of_birth, specialty } = form;
      const own = patient ? { sex, date_of_birth: date_of_birth || null } : { specialty };
      return api.patch<User>('/me', { name, phone, language, ...own });
    },
    {
      success: 'Profile saved',
      onSuccess: (updated) => {
        signedIn(updated);
        onClose();
      },
      quietError: true,
    },
  );
  const wrong = (key: string) => fieldError(save.error, key);
  return (
    <Sheet
      title="Profile"
      onClose={onClose}
      footer={<Button kind="main" title="Save" busy={save.isPending} onPress={() => save.mutate()} />}
    >
      <FormError message={generalError(save.error)} />
      <Input
        label="Full name"
        value={form.name}
        onChangeText={set('name')}
        autoComplete="name"
        textContentType="name"
        error={wrong('name')}
      />
      <Input
        label="Phone"
        value={form.phone}
        onChangeText={set('phone')}
        autoComplete="tel"
        keyboardType="phone-pad"
        error={wrong('phone')}
      />
      {patient ? (
        <>
          <DateField
            label="Date of birth"
            value={form.date_of_birth}
            onChange={set('date_of_birth')}
            latest={new Date()}
            error={wrong('date_of_birth')}
          />
          <Picker label="Sex" value={form.sex} onChange={set('sex')} options={SEX} error={wrong('sex')} />
          <Picker
            label="Language for care instructions"
            hint="Your doctor writes and reviews every translation. The app is in English."
            value={form.language}
            onChange={set('language')}
            options={(languages.data ?? []).map((l) => ({ value: l.code, label: l.name }))}
            error={wrong('language')}
          />
        </>
      ) : user.role === 'clinician' ? (
        <Input label="Specialty" value={form.specialty} onChangeText={set('specialty')} error={wrong('specialty')} />
      ) : null}
    </Sheet>
  );
}
