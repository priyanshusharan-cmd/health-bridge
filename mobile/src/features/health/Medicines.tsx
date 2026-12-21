import { useState } from 'react';
import { TIMING, plural } from '@web/lib/format';
import type { Medication } from '@web/lib/types';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useMedications } from '@/lib/queries';
import { Button, ErrorState, Grow, LinkText, List, Loading, Row, Section, Stack, Text, space } from '@/ui';
import { DoseStrip } from './DoseStrip';
import { MedicineSheet } from './MedicineSheet';
import { Source } from './Source';

export function Medicines({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending, error, refetch } = useMedications(pid);
  const [editing, setEditing] = useState<Medication | 'new'>();
  const stale = [keys.area(pid, 'medications'), keys.area(pid, 'brief')];
  const toggle = useAction(
    (m: Medication) => api.patch(`/medications/${m.id}`, { status: m.status === 'active' ? 'stopped' : 'active' }),
    { success: (_, m) => (m.status === 'active' ? `${m.name} marked as stopped` : `${m.name} restarted`), stale },
  );
  const confirm = useAction((m: Medication) => api.post(`/medications/${m.id}/verify`), {
    success: 'Medicine confirmed',
    stale,
  });
  const active = (data ?? []).filter((m) => m.status === 'active');
  const stopped = (data ?? []).filter((m) => m.status === 'stopped');

  return (
    <Section title="Medicines" action={<Button small title="Add" onPress={() => setEditing('new')} />}>
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data && !active.length ? (
        <Text tone="mute">
          {user.id === pid
            ? 'List every tablet, syrup or supplement you take, including ones you bought yourself. Your doctor confirms them at the visit.'
            : 'No medicines listed yet.'}
        </Text>
      ) : null}
      <List items={active} keyOf={(m) => m.id}>
        {(m) => (
          <Stack gap="sm" style={{ paddingVertical: space.md }}>
            <Row apart top>
              <Grow>
                <Text strong>
                  {m.name} <Text tone="mute">{m.dose}</Text>
                </Text>
                <Text v="small" tone="mute">
                  {[TIMING[m.timing], m.notes].filter(Boolean).join(' · ') || 'No timing noted'}
                </Text>
              </Grow>
              <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
            </Row>
            <Source source={m.source} by={m.verified_by} />
            <Row gap="xl" style={{ paddingVertical: space.xs }}>
              {user.role === 'clinician' && m.source !== 'clinician_verified' ? (
                <LinkText title="Confirm" accessibilityLabel={`Confirm ${m.name}`} onPress={() => confirm.mutate(m)} />
              ) : null}
              <LinkText title="Edit" accessibilityLabel={`Edit ${m.name}`} onPress={() => setEditing(m)} />
              <LinkText title="Stopped" accessibilityLabel={`${m.name} stopped`} onPress={() => toggle.mutate(m)} />
            </Row>
          </Stack>
        )}
      </List>
      {stopped.length ? (
        <Stack gap="sm">
          <Text v="small" tone="mute">
            {plural(stopped.length, 'stopped medicine')}
          </Text>
          {stopped.map((m) => (
            <Row key={m.id} apart>
              <Text v="small" tone="mute" struck style={{ flex: 1 }}>
                {m.name} {m.dose}
              </Text>
              <LinkText title="Restart" accessibilityLabel={`Restart ${m.name}`} onPress={() => toggle.mutate(m)} />
            </Row>
          ))}
        </Stack>
      ) : null}
      {editing ? (
        <MedicineSheet
          pid={pid}
          medicine={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
    </Section>
  );
}
