import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pattern, Row, Rule, Stack, Text, space, useColors } from '@/ui';

/** The product's mark: a staff holding a finished block and one that is waiting for someone. */
function Wordmark() {
  const c = useColors();
  return (
    <Row gap="md" accessible accessibilityLabel="HealthBridge">
      <View
        style={{
          borderLeftWidth: 1.5,
          borderRightWidth: 1.5,
          borderColor: c.ink,
          paddingHorizontal: 2.5,
          paddingVertical: 3,
          gap: 3,
        }}
      >
        <Pattern fill="done" style={{ width: 8, height: 11 }} />
        <Pattern fill="you" style={{ width: 8, height: 11 }} />
      </View>
      <Text v="display" style={{ fontSize: 24, lineHeight: 30 }}>
        HealthBridge
      </Text>
    </Row>
  );
}

export function AuthPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.paper }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        width: '100%',
        maxWidth: 480,
        alignSelf: 'center',
        paddingTop: insets.top + space.xl,
        paddingBottom: insets.bottom + space.xxl,
        paddingHorizontal: space.lg,
        gap: space.xl,
      }}
    >
      <Stack gap="xl">
        <Wordmark />
        <Rule strong />
      </Stack>
      <Stack gap="sm">
        <Text v="display" accessibilityRole="header">
          {title}
        </Text>
        {typeof intro === 'string' ? <Text tone="mute">{intro}</Text> : intro}
      </Stack>
      {children}
    </ScrollView>
  );
}
