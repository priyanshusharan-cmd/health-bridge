import { Pressable } from 'react-native';
import { longDay, plural, time } from '@web/lib/format';
import type { TodayQueue } from '@web/lib/types';
import { QueueRow } from '@/features/clinic/QueueRow';
import { useUser } from '@/lib/auth';
import { keys, useQueue, useRefresh, useToday } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Website } from '@/navigation/Website';
import { go } from '@/navigation/go';
import { Empty, ErrorState, Grow, List, Loading, Pattern, Row, Screen, Section, Text, space } from '@/ui';
import { PatientRow } from './PatientRow';

const HERE = ['waiting', 'ready', 'in_consult'];

export function DoctorToday() {
  const { data, error, isPending, refetch } = useToday();
  const refresh = useRefresh(keys.today, ['queue']);
  const nobody = data && !data.needs_you.length && !data.all_clear.length;
  const sub = data
    ? `${longDay(new Date())} · ${plural(data.counts.visits_today, 'visit')} today`
    : longDay(new Date());
  return (
    <Screen title="Today" sub={sub} corner={<Corner />} onRefresh={refresh}>
      <InClinic />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {nobody ? (
        <Empty title="No patients on your care list yet">
          Patients appear here once they accept your invitation, with their visit details and records.
        </Empty>
      ) : null}
      {data?.needs_you.length ? (
        <Section title={`Needs you · ${data.needs_you.length}`}>
          <List items={data.needs_you} keyOf={(card) => card.patient.id}>
            {(card) => <PatientRow card={card} />}
          </List>
        </Section>
      ) : data && !nobody ? (
        <Section title="Needs you">
          <Text tone="mute">Nothing is waiting for you.</Text>
        </Section>
      ) : null}
      {data?.visits_today.length ? <Visits rows={data.visits_today} /> : null}
    </Screen>
  );
}

/** People physically here for this doctor, in the order to see them. */
function InClinic() {
  const user = useUser();
  const { data } = useQueue(!!user.organization);
  const mine = (data?.encounters ?? []).filter((c) => c.clinician.id === user.id && HERE.includes(c.status));
  if (!mine.length) return null;
  return (
    <Section title={`In the clinic now · ${mine.length}`}>
      <List items={mine} keyOf={(c) => c.id}>
        {(c) => <QueueRow card={c} onPress={() => go(`/patients/${c.patient.id}`)} />}
      </List>
      <Website title="Write the consultation on the website" />
    </Section>
  );
}

function Visits({ rows }: { rows: TodayQueue['visits_today'] }) {
  return (
    <Section title="Visits today">
      <List items={rows} keyOf={(v) => v.id}>
        {(v) => (
          <Pressable
            accessibilityRole="link"
            onPress={() => go(`/patients/${v.patient_id}`)}
            style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
          >
            <Row gap="lg">
              <Pattern fill={v.status === 'completed' ? 'done' : 'you'} style={{ width: 14, height: 22 }} />
              <Text strong style={{ minWidth: 44 }}>
                {time(v.starts_at)}
              </Text>
              <Grow>
                <Text>{v.patient_name}</Text>
              </Grow>
              <Text v="small" tone="mute">
                {v.status === 'completed' ? 'Seen' : v.mode === 'video' ? 'Video call' : ''}
              </Text>
            </Row>
          </Pressable>
        )}
      </List>
    </Section>
  );
}
