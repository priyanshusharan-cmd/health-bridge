import { useState } from 'react';
import { ago, day, plural } from '@web/lib/format';
import type { Instruction } from '@web/lib/types';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useInstructions, useLanguages } from '@/lib/queries';
import { go } from '@/navigation/go';
import {
  Button,
  Empty,
  ErrorState,
  Frame,
  Input,
  LinkText,
  Loading,
  Pattern,
  Row,
  Section,
  Segmented,
  Sheet,
  Stack,
  Tag,
  Text,
} from '@/ui';
import { Tasks } from './Tasks';

export function CarePlan({ pid }: { pid: string }) {
  const mine = useUser().id === pid;
  const { data, isPending, error, refetch } = useInstructions(pid);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const current = data?.find((i) => i.status === 'published');
  const earlier = data?.filter((i) => i.status === 'superseded' || i.status === 'withdrawn') ?? [];
  return (
    <>
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {current ? <Current key={current.id} item={current} pid={pid} /> : null}
      {data && !current ? (
        <Empty title="No instructions yet">
          {mine
            ? 'After your visit, your doctor’s instructions appear here in plain language.'
            : 'Nothing has been sent to this patient.'}
        </Empty>
      ) : null}
      <Tasks pid={pid} />
      {earlier.length ? (
        <Section
          title="Earlier instructions"
          action={
            <LinkText
              title={earlierOpen ? 'Hide' : `Show ${plural(earlier.length, 'version')}`}
              onPress={() => setEarlierOpen(!earlierOpen)}
            />
          }
        >
          {earlierOpen ? earlier.map((i) => <Earlier key={i.id} item={i} />) : null}
        </Section>
      ) : null}
    </>
  );
}

function Current({ item, pid }: { item: Instruction; pid: string }) {
  const user = useUser();
  const mine = user.id === pid;
  const languages = useLanguages();
  const [view, setView] = useState<'own' | 'english'>(item.translated ? 'own' : 'english');
  const [asking, setAsking] = useState(false);
  const answer = useAction(
    () =>
      api.post(`/instructions/${item.id}/acknowledge`, {
        status: 'understood',
      }),
    {
      success: 'Thank you. Your doctor can see you have read this.',
      stale: [keys.area(pid, 'instructions'), keys.area(pid, 'overview')],
    },
  );
  const own = languages.data?.find((l) => l.code === item.language)?.name.split(' (')[0] ?? item.language;
  const seen = item.acknowledgement;

  return (
    <Frame>
      <Row apart wrap>
        <Text v="small" tone="mute" style={{ flexShrink: 1 }}>
          {item.author.name}, {day(item.published_at ?? item.created_at)}
        </Text>
        <Tag tone="solid" label="Current" />
      </Row>
      {item.translated ? (
        <Segmented
          label="Language"
          value={view}
          onChange={setView}
          options={[
            { value: 'own', label: own },
            { value: 'english', label: 'English' },
          ]}
        />
      ) : null}
      <Text v="lead" selectable accessibilityLanguage={view === 'own' ? item.language : 'en'}>
        {view === 'own' ? item.translated : item.plain}
      </Text>
      {seen ? (
        <Row>
          <Pattern fill={seen.status === 'understood' ? 'done' : 'you'} />
          <Text v="small" tone="mute" style={{ flex: 1 }}>
            {mine ? 'You' : 'The patient'}{' '}
            {seen.status === 'understood' ? 'marked these as understood' : 'asked a question'} {ago(seen.at)}
          </Text>
        </Row>
      ) : mine ? (
        <Row wrap>
          <Button kind="main" title="I understand" busy={answer.isPending} onPress={() => answer.mutate()} />
          <Button title="I have a question" onPress={() => setAsking(true)} />
        </Row>
      ) : (
        <Text v="small" tone="mute">
          Not yet acknowledged by the patient
        </Text>
      )}
      {asking ? <AskSheet item={item} pid={pid} onClose={() => setAsking(false)} /> : null}
    </Frame>
  );
}

function AskSheet({ item, pid, onClose }: { item: Instruction; pid: string; onClose: () => void }) {
  const [question, setQuestion] = useState('');
  const ask = useAction(
    () =>
      api.post<{ conversation_id: string | null }>(`/instructions/${item.id}/acknowledge`, {
        status: 'question',
        question,
      }),
    {
      success: 'Question sent to your care team',
      stale: [keys.area(pid, 'instructions'), ['inbox']],
      onSuccess: (r) => {
        onClose();
        if (r.conversation_id) go(`/messages/${r.conversation_id}`);
      },
    },
  );
  return (
    <Sheet
      title="Ask about these instructions"
      description="Your question starts a conversation with your care team."
      onClose={onClose}
      footer={
        <Button
          kind="main"
          title="Send question"
          busy={ask.isPending}
          disabled={question.trim().length < 3}
          onPress={() => ask.mutate()}
        />
      }
    >
      <Input label="Your question" value={question} onChangeText={setQuestion} lines={5} maxLength={2000} />
    </Sheet>
  );
}

function Earlier({ item }: { item: Instruction }) {
  return (
    <Frame tone="quiet">
      <Stack gap="xs">
        <Text v="small" tone="mute">
          {item.author.name}, {day(item.published_at ?? item.created_at, { year: true })}
        </Text>
        <Text>{item.translated || item.plain}</Text>
        {item.withdrawn ? (
          <Text v="small" tone="clash">
            Withdrawn by {item.withdrawn.by.name}: {item.withdrawn.reason}
          </Text>
        ) : null}
      </Stack>
    </Frame>
  );
}
