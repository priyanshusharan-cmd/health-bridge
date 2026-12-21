import { Pressable, View } from 'react-native';
import { minutesSince, person } from '@web/lib/format';
import type { QueueCard, VisitStatus } from '@web/lib/types';
import { QUEUE_WORD } from '@web/features/shared/progress';
import { useNow } from '@/lib/useNow';
import { Grow, Pattern, Row, Tag, Text, space, type Fill } from '@/ui';

const FILL: Record<VisitStatus, Fill> = {
  waiting: 'wait',
  ready: 'you',
  in_consult: 'you',
  completed: 'done',
  left: 'stale',
};
const LONGEST = 90; // minutes that fill the whole line

/** One person in the clinic: their token, why they came, and a bar as long as their wait. */
export function QueueRow({
  card,
  showDoctor,
  onPress,
}: {
  card: QueueCard;
  showDoctor?: boolean;
  onPress?: () => void;
}) {
  const now = useNow();
  const minutes = minutesSince(
    card.status === 'in_consult' ? (card.started_at ?? card.arrived_at) : card.arrived_at,
    now,
  );
  const share = Math.max(6, Math.min(100, (minutes / LONGEST) * 100));
  const why = [card.complaint, showDoctor ? card.clinician.name : ''].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole={onPress ? 'link' : undefined}
      accessible
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      <Row top gap="lg">
        <Text v="number" accessibilityLabel={`Token ${card.token}`} style={{ minWidth: 30 }}>
          {card.token}
        </Text>
        <Grow style={{ gap: space.xs }}>
          <Row apart>
            <Text strong style={{ flexShrink: 1 }}>
              {card.patient.name} <Text tone="mute">{person(card.patient)}</Text>
            </Text>
            {card.urgent ? <Tag tone="clash" label="Urgent" /> : null}
          </Row>
          <Text v="small" tone="mute" numberOfLines={2}>
            {why || 'No reason given'}
          </Text>
          <View style={{ gap: space.xs, marginTop: space.xs }}>
            <Pattern fill={FILL[card.status]} style={{ width: `${share}%`, height: 9 }} />
            <Text v="small">
              {QUEUE_WORD[card.status]} · {minutes} min
            </Text>
          </View>
        </Grow>
      </Row>
    </Pressable>
  );
}
