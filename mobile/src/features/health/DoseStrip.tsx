import { View } from 'react-native';
import { dose } from '@web/lib/format';
import { Pattern, Row, Text } from '@/ui';

const TIMES = ['Morning', 'Noon', 'Night'] as const;

/** The chemist's 1-0-1, drawn as three pockets of a strip and written out beside it. */
export function DoseStrip({ schedule, asNeeded }: { schedule: [number, number, number]; asNeeded: boolean }) {
  const onlyWhenNeeded = asNeeded && !schedule.some(Boolean);
  const words = onlyWhenNeeded ? 'Take when needed' : TIMES.map((t, i) => `${t} ${schedule[i]}`).join(', ');
  return (
    <Row gap="sm" accessible accessibilityLabel={words}>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {schedule.map((n, i) => (
          <Pattern key={TIMES[i]} fill={n ? 'done' : asNeeded ? 'wait' : 'none'} style={{ width: 18, height: 11 }} />
        ))}
      </View>
      <Text v="label" style={{ fontSize: 15, letterSpacing: 0.5, fontVariant: ['tabular-nums'] }}>
        {onlyWhenNeeded ? 'SOS' : dose(schedule)}
      </Text>
    </Row>
  );
}
