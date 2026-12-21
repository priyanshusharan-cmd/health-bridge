import { useState } from 'react';
import { ago, day } from '@web/lib/format';
import type { Intake } from '@web/lib/types';
import { api, errorMessage, fieldError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useIntake, useLanguages, useSite } from '@/lib/queries';
import { leave } from '@/navigation/go';
import {
  Button,
  ErrorState,
  FormError,
  Input,
  List,
  Loading,
  Picker,
  Screen,
  Section,
  Segmented,
  Stack,
  Text,
  space,
} from '@/ui';

export default function VisitDetails() {
  const user = useUser();
  const { data, isPending, error, refetch } = useIntake(user.id);
  return (
    <Screen
      back
      title="Visit details"
      sub="Write it the way you would say it. Any language is fine; your doctor sees your own words."
    >
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <DetailsForm key={data.current?.id ?? 'new'} current={data.current} /> : null}
      {data?.history.length ? (
        <Section title="Earlier visits">
          <List items={data.history} keyOf={(h) => h.id}>
            {(h) => (
              <Stack gap="xs" style={{ paddingVertical: space.md }}>
                <Text v="small" tone="mute">
                  {day(h.created_at, { year: true })}
                </Text>
                <Text numberOfLines={3}>{h.reason}</Text>
              </Stack>
            )}
          </List>
        </Section>
      ) : null}
    </Screen>
  );
}

const EMPTY = { reason: '', duration: '', questions: '' };
const asForm = ({ reason, duration, questions, language }: Intake) => ({ reason, duration, questions, language });

function DetailsForm({ current }: { current: Intake | null }) {
  const user = useUser();
  const languages = useLanguages();
  const site = useSite();
  const [fresh, setFresh] = useState(false);
  const [form, setForm] = useState(() => (current ? asForm(current) : { ...EMPTY, language: user.language }));
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const save = useAction(
    async () => {
      await api.put(`/patients/${user.id}/intake`, { ...form, new_visit: fresh });
      await api.post(`/patients/${user.id}/brief`);
    },
    {
      success: 'Sent. Your doctor sees this before your visit.',
      stale: [keys.patient(user.id)],
      onSuccess: leave,
      quietError: true,
    },
  );
  const wrong = (key: string) => fieldError(save.error, key);

  return (
    <Stack gap="xl">
      {current ? (
        <Segmented
          label="Which visit"
          value={fresh ? 'new' : 'same'}
          onChange={(v) => {
            setFresh(v === 'new');
            setForm(v === 'new' ? { ...EMPTY, language: form.language } : asForm(current));
          }}
          options={[
            { value: 'same', label: 'Update this visit' },
            { value: 'new', label: 'A new problem' },
          ]}
        />
      ) : null}
      <FormError message={save.error && !wrong('reason') ? errorMessage(save.error) : undefined} />
      <Input
        label="What is bothering you?"
        hint="What you feel, where, what makes it better or worse."
        value={form.reason}
        onChangeText={set('reason')}
        error={wrong('reason')}
        placeholder="I get breathless when I climb the stairs at work, and I am tired by lunchtime."
        lines={6}
      />
      <Input
        label="Since when?"
        value={form.duration}
        onChangeText={set('duration')}
        error={wrong('duration')}
        placeholder="About two weeks"
      />
      <Input
        label="What do you want to ask?"
        hint="One question on each line. They reach the doctor so none gets forgotten."
        value={form.questions}
        onChangeText={set('questions')}
        error={wrong('questions')}
        placeholder="Do I need to change my tablets?"
        lines={4}
      />
      <Picker
        label="Language you wrote in"
        value={form.language}
        onChange={set('language')}
        options={(languages.data ?? []).map((l) => ({ value: l.code, label: l.name }))}
      />
      <Stack gap="sm">
        <Button
          kind="main"
          title="Send to my doctor"
          busy={save.isPending}
          disabled={!form.reason.trim()}
          onPress={() => save.mutate()}
        />
        {current && !fresh ? (
          <Text v="small" tone="mute" center>
            Last sent {ago(current.updated_at)}
          </Text>
        ) : null}
      </Stack>
      <Text v="small" tone="mute">
        This form is not monitored in real time. For chest pain, trouble breathing or heavy bleeding, call{' '}
        {site.data?.emergency_number ?? 'your local emergency number'} now.
      </Text>
    </Stack>
  );
}
