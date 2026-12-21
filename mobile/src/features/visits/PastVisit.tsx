import { Pressable } from 'react-native';
import { day } from '@web/lib/format';
import type { EncounterSummary } from '@web/lib/types';
import { go } from '@/navigation/go';
import { Grow, Row, Text, space } from '@/ui';

export function PastVisit({ visit }: { visit: EncounterSummary }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => go(`/visits/${visit.id}`)}
      style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      <Row apart top>
        <Grow>
          <Text strong>{visit.diagnoses.map((d) => d.text).join(', ') || visit.complaint || 'Visit'}</Text>
          <Text v="small" tone="mute">
            {visit.clinician.name}
          </Text>
          {visit.medicines.length ? (
            <Text v="small" tone="mute">
              {visit.medicines.join(', ')}
            </Text>
          ) : null}
        </Grow>
        <Text v="small" tone="mute">
          {day(visit.day)}
        </Text>
      </Row>
    </Pressable>
  );
}
