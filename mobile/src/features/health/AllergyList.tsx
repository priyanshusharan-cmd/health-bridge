import { useState } from 'react';
import type { Allergy } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useAllergies } from '@/lib/queries';
import {
  Button,
  FormError,
  Grow,
  Input,
  LinkText,
  List,
  Loading,
  Picker,
  Row,
  Section,
  Sheet,
  Stack,
  Tag,
  Text,
  space,
} from '@/ui';
import { Source } from './Source';

const SEVERITY: { value: Allergy['severity']; label: string; note?: string }[] = [
  { value: 'unknown', label: 'Not sure' },
  { value: 'mild', label: 'Mild' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'severe', label: 'Severe', note: 'Swelling or trouble breathing' },
];

export function AllergyList({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending } = useAllergies(pid);
  const [adding, setAdding] = useState(false);
  const stale = [keys.area(pid, 'allergies'), keys.area(pid, 'brief')];
  const confirm = useAction((a: Allergy) => api.post(`/allergies/${a.id}/verify`), {
    success: 'Allergy confirmed',
    stale,
  });
  const remove = useAction((a: Allergy) => api.del(`/allergies/${a.id}`), {
    success: (_, a) => `${a.substance} removed`,
    stale,
  });
  return (
    <Section title="Allergies" action={<Button small title="Add" onPress={() => setAdding(true)} />}>
      {isPending ? <Loading /> : null}
      {data && !data.length ? (
        <Text tone="mute">
          {user.id === pid
            ? 'None listed. If you have none that you know of, tell your doctor at the visit so it can be recorded.'
            : 'None listed. Ask the patient before prescribing.'}
        </Text>
      ) : null}
      <List items={data ?? []} keyOf={(a) => a.id}>
        {(a) => (
          <Stack gap="sm" style={{ paddingVertical: space.md }}>
            <Row apart top>
              <Grow>
                <Text strong>{a.substance}</Text>
                <Text v="small" tone="mute">
                  {a.reaction || 'Reaction not described'}
                </Text>
              </Grow>
              {a.severity === 'unknown' ? null : (
                <Tag tone={a.severity === 'severe' ? 'clash' : 'quiet'} label={a.severity} />
              )}
            </Row>
            <Source source={a.source} by={a.verified_by} />
            <Row gap="xl" style={{ paddingVertical: space.xs }}>
              {user.role === 'clinician' && a.source !== 'clinician_verified' ? (
                <LinkText
                  title="Confirm"
                  accessibilityLabel={`Confirm ${a.substance}`}
                  onPress={() => confirm.mutate(a)}
                />
              ) : null}
              <LinkText title="Remove" accessibilityLabel={`Remove ${a.substance}`} onPress={() => remove.mutate(a)} />
            </Row>
          </Stack>
        )}
      </List>
      {adding ? <AllergySheet pid={pid} onClose={() => setAdding(false)} /> : null}
    </Section>
  );
}

function AllergySheet({ pid, onClose }: { pid: string; onClose: () => void }) {
  const [substance, setSubstance] = useState('');
  const [reaction, setReaction] = useState('');
  const [severity, setSeverity] = useState<Allergy['severity']>('unknown');
  const save = useAction(() => api.post(`/patients/${pid}/allergies`, { substance, reaction, severity }), {
    success: 'Allergy added',
    stale: ['allergies', 'brief', 'overview'].map((area) => keys.area(pid, area)),
    onSuccess: onClose,
    quietError: true,
  });
  return (
    <Sheet
      title="Add an allergy"
      onClose={onClose}
      footer={<Button kind="main" title="Save" busy={save.isPending} onPress={() => save.mutate()} />}
    >
      <FormError message={generalError(save.error)} />
      <Input
        label="Medicine, food or substance"
        value={substance}
        onChangeText={setSubstance}
        error={fieldError(save.error, 'substance')}
        placeholder="Penicillin"
      />
      <Input
        label="What happened"
        value={reaction}
        onChangeText={setReaction}
        error={fieldError(save.error, 'reaction')}
        placeholder="Itchy rash after two days"
      />
      <Picker label="How bad was it" value={severity} onChange={setSeverity} options={SEVERITY} />
    </Sheet>
  );
}
