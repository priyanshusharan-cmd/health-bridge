import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rule, Stack } from './layout';
import { Text } from './Text';
import { TOUCH, space, useColors } from './theme';

const WIDEST = 720; // on a tablet, lines stay short enough to read

function Back() {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      style={{ width: TOUCH, height: TOUCH, marginLeft: -14, alignItems: 'center', justifyContent: 'center' }}
    >
      <ChevronLeft size={26} color={c.ink} strokeWidth={1.6} />
    </Pressable>
  );
}

export interface ScreenProps {
  title: string;
  sub?: string;
  back?: boolean;
  /** Beside the title, usually one small icon. */
  corner?: ReactNode;
  /** Under the title: the main action of the screen and little else. */
  actions?: ReactNode;
  onRefresh?: () => Promise<unknown>;
  children: ReactNode;
}

/** The frame of every page: title, one line under it, a rule, then the content. */
export function Screen({ title, sub, back, corner, actions, onRefresh, children }: ScreenProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      await onRefresh?.();
    } finally {
      setPulling(false);
    }
  };
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.paper }}
      contentContainerStyle={{
        width: '100%',
        maxWidth: WIDEST,
        alignSelf: 'center',
        paddingTop: insets.top + (back ? space.xs : space.lg),
        paddingBottom: insets.bottom + space.xxxl,
        paddingHorizontal: space.lg,
        gap: space.xl,
      }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={c.ink} colors={[c.ink]} />
        ) : undefined
      }
    >
      <Stack gap="md">
        {back ? <Back /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
          <Stack gap="xs" style={{ flex: 1 }}>
            <Text v="display" accessibilityRole="header">
              {title}
            </Text>
            {sub ? <Text tone="mute">{sub}</Text> : null}
          </Stack>
          {corner}
        </View>
        {actions ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{actions}</View> : null}
        <Rule strong />
      </Stack>
      {children}
    </ScrollView>
  );
}

/** A named part of a page. */
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Stack gap="md">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Text v="label" accessibilityRole="header" style={{ flexShrink: 1 }}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </Stack>
  );
}
