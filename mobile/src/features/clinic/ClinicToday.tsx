import { useState } from 'react';
import { longDay, plural, time } from '@web/lib/format';
import type { QueueCard, QueueDay } from '@web/lib/types';
import { useUser } from '@/lib/auth';
import { useQueue, useRefresh } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Website } from '@/navigation/Website';
import { Empty, ErrorState, Grow, List, Loading, Row, Screen, Section, Text, space } from '@/ui';
import { MeasureSheet } from './MeasureSheet';
import { QueueRow } from './QueueRow';

const HERE = ['waiting', 'ready', 'in_consult'];

/** The clinic's day at a glance for everyone who runs it: who is here, who is expected, who has been seen. */
export function ClinicToday() {
  const user = useUser();
  const seesQueue = !!user.organization && user.permissions.includes('queue');
  const { data, error, isPending, refetch } = useQueue(seesQueue);
  const refresh = useRefresh(['queue']);
  const [measuring, setMeasuring] = useState<QueueCard>();
  const measures = (c: QueueCard) => user.permissions.includes('triage') && c.status !== 'in_consult';
  const here = (data?.encounters ?? []).filter((c) => HERE.includes(c.status));
  const sub = [longDay(new Date()), user.organization?.name].filter(Boolean).join(' · ');
  if (!seesQueue)
    return (
      <Screen title="Today" sub={sub} corner={<Corner />}>
        <Empty title="Your work is on the website" action={<Website title="Open the website" />}>
          This app shows you notifications and your account. Sign in on a computer for everything else.
        </Empty>
      </Screen>
    );
  return (
    <Screen title="Today" sub={sub} corner={<Corner />} onRefresh={refresh}>
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data ? (
        <>
          <Section title={here.length ? `In the clinic · ${here.length}` : 'In the clinic'}>
            {here.length ? (
              <List items={here} keyOf={(c) => c.id}>
                {(c) => <QueueRow card={c} showDoctor onPress={measures(c) ? () => setMeasuring(c) : undefined} />}
              </List>
            ) : (
              <Text tone="mute">Nobody is waiting.</Text>
            )}
          </Section>
          <Expected rows={data.expected} />
          <Text tone="mute">
            {plural(data.encounters.filter((c) => c.status === 'completed').length, 'patient')} seen today
          </Text>
          <Website title="Open your workspace" />
        </>
      ) : null}
      {measuring ? <MeasureSheet card={measuring} onClose={() => setMeasuring(undefined)} /> : null}
    </Screen>
  );
}

function Expected({ rows }: { rows: QueueDay['expected'] }) {
  if (!rows.length) return null;
  return (
    <Section title={`Expected · ${rows.length}`}>
      <List items={rows} keyOf={(a) => a.id}>
        {(a) => (
          <Row top gap="lg" style={{ paddingVertical: space.md }}>
            <Text strong style={{ minWidth: 44 }}>
              {time(a.starts_at)}
            </Text>
            <Grow>
              <Text>{a.patient.name}</Text>
              <Text v="small" tone="mute">
                {a.clinician_name}
                {a.mode === 'video' ? ' · video call' : ''}
              </Text>
            </Grow>
          </Row>
        )}
      </List>
    </Section>
  );
}
