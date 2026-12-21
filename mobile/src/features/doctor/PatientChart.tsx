import { Linking } from 'react-native';
import { BRIEF_WORD } from '@web/features/shared/briefWords';
import { kindLabel, readingText } from '@web/features/shared/vitals';
import { ago, day, person, plural, whenInText } from '@web/lib/format';
import type { Overview, PatientCard } from '@web/lib/types';
import { keys, useIntake, useOverview, useRefresh } from '@/lib/queries';
import { Line } from '@/navigation/Line';
import { go } from '@/navigation/go';
import { Button, ErrorState, List, LinkText, Loading, Notice, Row, Screen, Section, Stack, Text } from '@/ui';
import { StepStaff } from './PatientRow';

export function PatientChart({ pid }: { pid: string }) {
  const { data, isPending, error, refetch } = useOverview(pid);
  const refresh = useRefresh(keys.patient(pid));
  const phone = data?.patient.phone;
  const visit = data?.card.next_visit;
  const sub = data
    ? [person(data.patient), visit ? `next visit ${whenInText(visit.starts_at)}` : 'no visit booked']
        .filter(Boolean)
        .join(' · ')
    : undefined;
  return (
    <Screen
      back
      title={data?.patient.name ?? 'Patient'}
      sub={sub}
      actions={
        phone ? <Button title={`Call ${phone}`} onPress={() => void Linking.openURL(`tel:${phone}`)} /> : undefined
      }
      onRefresh={refresh}
    >
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <Chart data={data} /> : null}
    </Screen>
  );
}

function Chart({ data }: { data: Overview }) {
  const { patient, card, counts, latest_vitals, open_tasks, open_task_count, care_team } = data;
  const base = `/patients/${patient.id}`;
  const pages = [
    {
      title: 'Brief',
      note: card.progress.brief_status ? BRIEF_WORD[card.progress.brief_status] : 'Not prepared',
      to: `${base}/brief`,
    },
    { title: 'Records', note: String(counts.records), to: `${base}/records` },
    {
      title: 'Health',
      note: `${plural(counts.medications, 'medicine')}, ${plural(counts.allergies, 'allergy', 'allergies')}`,
      to: `${base}/health`,
    },
    { title: 'Visits', to: `${base}/visits` },
    { title: 'Care plan', note: open_task_count ? `${open_task_count} open` : undefined, to: `${base}/care-plan` },
    {
      title: 'Messages',
      note: counts.unread_messages ? `${counts.unread_messages} new` : undefined,
      to: `${base}/messages`,
    },
  ];
  return (
    <>
      <Stack>
        <Row>
          <StepStaff steps={card.progress.steps} />
        </Row>
        {card.reasons.map((reason) => (
          <Waiting key={reason.kind + reason.text} reason={reason} card={card} />
        ))}
      </Stack>
      <Section title="Chart">
        <List items={pages} keyOf={(p) => p.to}>
          {(p) => <Line title={p.title} note={p.note} onPress={() => go(p.to)} />}
        </List>
      </Section>
      <Reason pid={patient.id} />
      {latest_vitals.length ? (
        <Section title="Latest readings">
          {latest_vitals.map((v) => (
            <Row key={v.id} apart>
              <Text tone="mute" style={{ flex: 1 }}>
                {kindLabel(v.type)}
              </Text>
              <Text>
                <Text strong>{readingText(v)}</Text> {v.unit}
                <Text v="small" tone="mute">
                  {' '}
                  · {day(v.measured_at)}
                </Text>
              </Text>
            </Row>
          ))}
        </Section>
      ) : null}
      {open_tasks.length ? (
        <Section title="Open tasks">
          {open_tasks.map((t) => (
            <Text key={t.id}>
              {t.title}
              {t.due_date ? <Text tone="mute"> · due {day(t.due_date)}</Text> : null}
            </Text>
          ))}
        </Section>
      ) : null}
      <Section title="Care team">
        {care_team.map((m) => (
          <Text key={m.id}>
            {m.name}
            <Text tone="mute"> · {m.specialty || 'Doctor'}</Text>
          </Text>
        ))}
      </Section>
    </>
  );
}

const BRIEF_LINK: Partial<Record<PatientCard['reasons'][number]['kind'], string>> = {
  review: 'Review the brief',
  flagged: 'Open the brief',
  prepare: 'Prepare a brief',
};

/** Something that waits for the doctor, with the page where it is done when that page is in the app. */
function Waiting({ reason, card }: { reason: PatientCard['reasons'][number]; card: PatientCard }) {
  const clash = reason.kind === 'flagged' || (reason.kind === 'review' && card.progress.conflicts > 0);
  return (
    <Notice title={reason.text} fill={clash ? 'clash' : 'you'}>
      {reason.kind === 'message' && reason.conversation_id ? (
        <LinkText title="Reply" onPress={() => go(`/messages/${reason.conversation_id}`)} />
      ) : reason.kind in BRIEF_LINK ? (
        <LinkText title={BRIEF_LINK[reason.kind]!} onPress={() => go(`/patients/${card.patient.id}/brief`)} />
      ) : null}
    </Notice>
  );
}

function Reason({ pid }: { pid: string }) {
  const { data } = useIntake(pid);
  const current = data?.current;
  if (!data) return null;
  return (
    <Section title="Reason for the visit">
      {current ? (
        <Stack>
          <Text v="lead" selectable>
            “{current.reason}”
          </Text>
          {current.duration ? (
            <Text>
              <Text tone="mute">How long: </Text>
              {current.duration}
            </Text>
          ) : null}
          {current.questions ? (
            <Text>
              <Text tone="mute">Wants to ask: </Text>
              {current.questions}
            </Text>
          ) : null}
          <Text v="small" tone="mute">
            Updated {ago(current.updated_at)}
          </Text>
        </Stack>
      ) : (
        <Text tone="mute">The patient has not shared visit details yet.</Text>
      )}
    </Section>
  );
}
