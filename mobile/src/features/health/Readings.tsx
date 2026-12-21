import { useState } from 'react';
import { KINDS, kindLabel, readingText } from '@web/features/shared/vitals';
import { when } from '@web/lib/format';
import type { Vital, VitalType } from '@web/lib/types';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useVitals } from '@/lib/queries';
import { Button, Grow, LinkText, List, Loading, Picker, Row, Section, Segmented, Text, space } from '@/ui';
import { ReadingSheet } from './ReadingSheet';
import { Trend, type Series } from './Trend';

const PERIODS = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
] as const;
const AT_FIRST = 5;

const seriesOf = (type: VitalType, readings: Vital[]): Series[] => {
  const line = (key: 'value' | 'systolic' | 'diastolic', label: string, dashed = false): Series => ({
    key,
    label,
    dashed,
    points: readings.flatMap((r) => (r[key] === null ? [] : [{ t: r.measured_at, v: r[key] }])),
  });
  return type === 'blood_pressure'
    ? [line('systolic', 'Systolic'), line('diastolic', 'Diastolic', true)]
    : [line('value', kindLabel(type))];
};

export function Readings({ pid }: { pid: string }) {
  const user = useUser();
  const [days, setDays] = useState<(typeof PERIODS)[number]['value']>('90');
  const [chosen, setChosen] = useState<VitalType>();
  const [all, setAll] = useState(false);
  const [logging, setLogging] = useState(false);
  const { data, isPending } = useVitals(pid, Number(days));
  const kinds = KINDS.filter((k) => data?.readings.some((r) => r.type === k.type));
  const kind = kinds.find((k) => k.type === chosen) ?? kinds[0];
  const readings = (data?.readings ?? [])
    .filter((r) => r.type === kind?.type)
    .sort((a, b) => b.measured_at.localeCompare(a.measured_at));
  const remove = useAction((id: string) => api.del(`/vitals/${id}`), {
    success: 'Reading deleted',
    stale: [keys.area(pid, 'vitals')],
  });

  return (
    <Section title="Readings" action={<Button small title="Log" onPress={() => setLogging(true)} />}>
      <Segmented label="Period" value={days} onChange={setDays} options={[...PERIODS]} />
      {isPending ? <Loading /> : null}
      {data && !kind ? (
        <Text tone="mute">
          {user.id === pid
            ? 'Log blood pressure, sugar, weight or other readings you take at home. Your doctor sees the trend before your visit.'
            : 'No readings in this period.'}
        </Text>
      ) : null}
      {kind ? (
        <>
          {kinds.length > 1 ? (
            <Picker
              label="Reading"
              value={kind.type}
              onChange={setChosen}
              options={kinds.map((k) => ({ value: k.type, label: k.label, note: k.unit }))}
            />
          ) : null}
          <Trend series={seriesOf(kind.type, readings)} unit={kind.unit} days={Number(days)} />
          <List items={all ? readings : readings.slice(0, AT_FIRST)} keyOf={(r) => r.id}>
            {(r) => (
              <Row apart style={{ paddingVertical: space.md }}>
                <Grow>
                  <Text strong>
                    {readingText(r)} <Text tone="mute">{r.unit}</Text>
                  </Text>
                  <Text v="small" tone="mute">
                    {[when(r.measured_at), r.context.replace('_', ' '), r.note].filter(Boolean).join(' · ')}
                  </Text>
                </Grow>
                {r.recorded_by.id === user.id ? (
                  <LinkText
                    title="Delete"
                    accessibilityLabel={`Delete the reading ${readingText(r)}`}
                    onPress={() => remove.mutate(r.id)}
                  />
                ) : null}
              </Row>
            )}
          </List>
          {!all && readings.length > AT_FIRST ? (
            <LinkText title={`Show all ${readings.length} readings`} onPress={() => setAll(true)} />
          ) : null}
        </>
      ) : null}
      {logging ? (
        <ReadingSheet pid={pid} first={kind?.type ?? KINDS[0].type} onClose={() => setLogging(false)} />
      ) : null}
    </Section>
  );
}
