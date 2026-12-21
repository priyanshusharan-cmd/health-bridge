import { Pressable, View } from 'react-native';
import { STEP, nextStep, stepWords } from '@web/features/patient/nextStep';
import { TIMING, ago, firstName, longDay, plural, rupees, whenInText } from '@web/lib/format';
import type { MyPlace, Overview } from '@web/lib/types';
import { DoseStrip } from '@/features/health/DoseStrip';
import { useUser } from '@/lib/auth';
import { keys, useInstructions, useInvoices, useMedications, useMyPlace, useOverview, useRefresh } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { go } from '@/navigation/go';
import {
  Button,
  ErrorState,
  Frame,
  Grow,
  HAIR,
  LinkText,
  List,
  Loading,
  Pattern,
  Row,
  Screen,
  Section,
  Stack,
  Text,
  fillFor,
  space,
  useColors,
} from '@/ui';

export function PatientHome() {
  const user = useUser();
  const overview = useOverview(user.id);
  const place = useMyPlace();
  const refresh = useRefresh(keys.patient(user.id), ['queue']);
  const o = overview.data;
  const visit = o?.card.next_visit;
  const live = place.data?.visit;
  const sub = visit
    ? `Next visit ${whenInText(visit.starts_at)}, ${visit.mode === 'video' ? 'by video' : visit.location}`
    : `${longDay(new Date())} · ${live ? 'You are checked in' : 'No visit booked'}`;

  return (
    <Screen title={firstName(user.name)} sub={sub} corner={<Corner />} onRefresh={refresh}>
      {live ? <Token visit={live} /> : null}
      {overview.error ? <ErrorState error={overview.error} retry={overview.refetch} /> : null}
      {o ? <Content o={o} /> : overview.error ? null : <Loading />}
    </Screen>
  );
}

/** Where someone stands in the queue, once the front desk has checked them in. */
function Token({ visit }: { visit: NonNullable<MyPlace['visit']> }) {
  const headline =
    visit.status === 'in_consult'
      ? `${visit.clinician.name} is with you now`
      : visit.ahead === 0
        ? 'You are next'
        : `${plural(visit.ahead, 'person', 'people')} ahead of you`;
  const serving = visit.now_serving && visit.status !== 'in_consult' ? ` · now seeing token ${visit.now_serving}` : '';
  return (
    <Frame accessibilityLiveRegion="polite">
      <Row gap="lg">
        <Stack gap="xs">
          <Text v="label">Token</Text>
          <Text v="display" style={{ fontSize: 48, lineHeight: 54 }}>
            {visit.token}
          </Text>
        </Stack>
        <Grow style={{ gap: space.xs }}>
          <Text v="heading">{headline}</Text>
          <Text v="small" tone="mute">
            {visit.clinician.name}, {visit.clinic}
            {serving}
          </Text>
          {visit.status === 'waiting' ? (
            <Text v="small" tone="mute">
              A nurse will take your measurements first.
            </Text>
          ) : null}
        </Grow>
      </Row>
    </Frame>
  );
}

function Content({ o }: { o: Overview }) {
  const user = useUser();
  const instructions = useInstructions(user.id);
  const medications = useMedications(user.id);
  const invoices = useInvoices(user.id);
  const current = instructions.data?.find((i) => i.status === 'published');
  const step = nextStep(o, current);
  const medicines = (medications.data ?? []).filter((m) => m.status === 'active');
  const due = (invoices.data ?? []).filter((b) => b.balance > 0 && b.status !== 'void');

  return (
    <>
      <Frame>
        <Text v="heading">{step?.title ?? 'You are ready for your visit'}</Text>
        <Text>
          {step?.body ?? 'Your doctor has what you shared. Add anything new and it reaches them straight away.'}
        </Text>
        {step ? (
          <Button kind="main" title={step.action} onPress={() => go(step.to)} style={{ alignSelf: 'flex-start' }} />
        ) : null}
      </Frame>
      <Section title="Your visit so far">
        <Steps o={o} />
      </Section>
      {current ? (
        <Section
          title="What your doctor asked you to do"
          action={<LinkText title="Care plan" onPress={() => go('/care-plan')} />}
        >
          <Text v="lead">{current.translated || current.plain}</Text>
          <Text v="small" tone="mute">
            {current.author.name}, {ago(current.published_at ?? current.created_at)}
          </Text>
        </Section>
      ) : null}
      <Section title="Your medicines" action={<LinkText title="Health" onPress={() => go('/health')} />}>
        {medicines.length ? (
          <List items={medicines} keyOf={(m) => m.id}>
            {(m) => (
              <Row apart style={{ paddingVertical: space.md }}>
                <Grow>
                  <Text strong>
                    {m.name} <Text tone="mute">{m.dose}</Text>
                  </Text>
                  {TIMING[m.timing] ? (
                    <Text v="small" tone="mute">
                      {TIMING[m.timing]}
                    </Text>
                  ) : null}
                </Grow>
                <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
              </Row>
            )}
          </List>
        ) : medications.data ? (
          <Text tone="mute">None listed. Add what you take, so it can be checked against anything new.</Text>
        ) : null}
      </Section>
      {due.length ? (
        <Section title="To pay" action={<LinkText title="Bills" onPress={() => go('/bills')} />}>
          {due.map((b) => (
            <Row key={b.id} apart>
              <Text style={{ flex: 1 }}>{b.items.map((i) => i.name).join(', ')}</Text>
              <Text strong>{rupees(b.balance)}</Text>
            </Row>
          ))}
          <Text v="small" tone="mute">
            Pay at the front desk.
          </Text>
        </Section>
      ) : null}
      <Section title="Your care team">
        {o.care_team.length ? (
          o.care_team.map((m) => (
            <Text key={m.id}>
              <Text strong>{m.name}</Text>
              <Text tone="mute">
                {m.specialty ? `  ${m.specialty}` : ''}
                {m.online ? ' · online now' : ''}
              </Text>
            </Text>
          ))
        ) : (
          <Text tone="mute">
            You have not joined a clinic yet. Ask for an invitation link, or give the front desk this email address:{' '}
            {user.email}
          </Text>
        )}
      </Section>
    </>
  );
}

/** The five steps of a visit, hung on one staff line. */
function Steps({ o }: { o: Overview }) {
  const c = useColors();
  return (
    <View>
      <View
        style={{
          position: 'absolute',
          top: 20,
          bottom: 20,
          left: 6,
          width: 6,
          borderLeftWidth: HAIR,
          borderRightWidth: HAIR,
          borderColor: c.ink,
        }}
      />
      {o.card.progress.steps.map((s) => (
        <Pressable
          key={s.key}
          accessibilityRole="link"
          onPress={() => go(STEP[s.key].to)}
          style={({ pressed }) => ({ paddingVertical: space.sm, opacity: pressed ? 0.6 : 1 })}
        >
          <Row gap="lg">
            <Pattern
              fill={s.key === 'review' && s.state === 'flag' ? 'wait' : fillFor(s.state)}
              style={{ width: 18, height: 30, backgroundColor: s.state === 'done' ? c.ink : c.paper }}
            />
            <Grow>
              <Text strong>{STEP[s.key].label}</Text>
              <Text v="small" tone="mute">
                {stepWords(s, o.card.progress.brief_status)}
              </Text>
            </Grow>
          </Row>
        </Pressable>
      ))}
    </View>
  );
}
