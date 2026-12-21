import { useState } from 'react';
import { ago, day } from '@web/lib/format';
import type { CareTask } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useTasks } from '@/lib/queries';
import {
  Button,
  Check,
  DateField,
  FormError,
  Input,
  LinkText,
  List,
  Row,
  Section,
  Sheet,
  Stack,
  Text,
  space,
} from '@/ui';

export function Tasks({ pid }: { pid: string }) {
  const clinician = useUser().role === 'clinician';
  const { data } = useTasks(pid);
  const [adding, setAdding] = useState(false);
  const stale = [keys.area(pid, 'tasks'), keys.area(pid, 'overview')];
  const toggle = useAction((t: CareTask) => api.patch(`/tasks/${t.id}`, { done: t.status !== 'done' }), { stale });
  const remove = useAction((t: CareTask) => api.del(`/tasks/${t.id}`), { success: 'Task removed', stale });
  const openFirst = [...(data ?? [])].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));

  return (
    <Section title="Tasks" action={clinician ? <Button small title="Add" onPress={() => setAdding(true)} /> : null}>
      {data && !data.length ? (
        <Text tone="mute">{clinician ? 'No tasks for this patient.' : 'You have nothing to do right now.'}</Text>
      ) : null}
      <List items={openFirst} keyOf={(t) => t.id}>
        {(t) => (
          <Row apart top style={{ paddingVertical: space.sm }}>
            <Stack style={{ flex: 1 }}>
              <Check label={t.title} checked={t.status === 'done'} onChange={() => toggle.mutate(t)}>
                <Text struck={t.status === 'done'} tone={t.status === 'done' ? 'mute' : 'ink'}>
                  {t.title}
                </Text>
                <Text v="small" tone="mute">
                  {t.status === 'done' && t.completed_at
                    ? `Done ${ago(t.completed_at)}`
                    : `${t.due_date ? `Due ${day(t.due_date)}` : 'No due date'} · from ${t.created_by.name}`}
                </Text>
                {t.detail ? <Text v="small">{t.detail}</Text> : null}
              </Check>
            </Stack>
            {clinician ? (
              <LinkText title="Remove" accessibilityLabel={`Remove ${t.title}`} onPress={() => remove.mutate(t)} />
            ) : null}
          </Row>
        )}
      </List>
      {adding ? <TaskSheet pid={pid} onClose={() => setAdding(false)} /> : null}
    </Section>
  );
}

function TaskSheet({ pid, onClose }: { pid: string; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const add = useAction(() => api.post(`/patients/${pid}/tasks`, { title, due_date: due || null }), {
    success: 'Task added',
    stale: [keys.area(pid, 'tasks')],
    onSuccess: onClose,
    quietError: true,
  });
  return (
    <Sheet
      title="Add a task"
      onClose={onClose}
      footer={<Button kind="main" title="Add task" busy={add.isPending} onPress={() => add.mutate()} />}
    >
      <FormError message={generalError(add.error)} />
      <Input
        label="What should the patient do?"
        value={title}
        onChangeText={setTitle}
        error={fieldError(add.error, 'title')}
        placeholder="Bring your glucometer to the visit"
      />
      <DateField
        label="Due"
        value={due}
        onChange={setDue}
        earliest={new Date()}
        clearable
        error={fieldError(add.error, 'due_date')}
      />
    </Sheet>
  );
}
