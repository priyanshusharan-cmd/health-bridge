import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rule, Stack, Text, Wordmark, space, useColors } from '@/ui';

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
