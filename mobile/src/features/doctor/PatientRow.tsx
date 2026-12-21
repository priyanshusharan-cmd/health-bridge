import { Pressable, View } from 'react-native';
import { mostPressing, progressSummary } from '@web/features/shared/progress';
import { when } from '@web/lib/format';
import type { PatientCard, Progress } from '@web/lib/types';
import { go } from '@/navigation/go';
import { Grow, HAIR, Pattern, Row, Text, fillFor, space, useColors } from '@/ui';

/** The five steps of a visit as blocks between two staff lines: how full it looks is how ready the patient is. */
export function StepStaff({ steps }: { steps: Progress['steps'] }) {
  const c = useColors();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={progressSummary(steps)}
      style={{
        flexDirection: 'row',
        gap: 3,
        paddingVertical: 3,
        borderTopWidth: HAIR,
        borderBottomWidth: HAIR,
        borderColor: c.ink,
      }}
    >
      {steps.map((s) => (
        <Pattern key={s.key} fill={fillFor(s.state)} style={{ width: 20, height: 12 }} />
      ))}
    </View>
  );
}

export function PatientRow({ card }: { card: PatientCard }) {
  const { patient, progress, next_visit } = card;
  const pressing = mostPressing(card);
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => go(`/patients/${patient.id}`)}
      style={({ pressed }) => ({ paddingVertical: space.md, gap: space.sm, opacity: pressed ? 0.6 : 1 })}
    >
      <Row apart top>
        <Grow>
          <Text strong>
            {patient.name}
            {patient.age === null ? null : <Text tone="mute"> {patient.age}</Text>}
          </Text>
          <Text v="small" tone="mute" numberOfLines={1}>
            {progress.intake_reason ?? 'No visit details yet'}
          </Text>
        </Grow>
        {next_visit ? <Text v="small">{when(next_visit.starts_at)}</Text> : null}
      </Row>
      <Row gap="md">
        <StepStaff steps={progress.steps} />
        <Text v="small" tone={pressing.clash ? 'clash' : 'mute'} style={{ flex: 1 }}>
          {pressing.text}
        </Text>
      </Row>
    </Pressable>
  );
}
