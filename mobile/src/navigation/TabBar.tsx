import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { HAIR, Text, space, useColors } from '@/ui';

/** The bar at the bottom. The page you are on carries a block of ink above it, like a beat on the staff. */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const c = useColors();
  if (state.routes.length < 2) return null;
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        backgroundColor: c.paper,
        borderTopWidth: HAIR,
        borderColor: c.ink,
        paddingBottom: insets.bottom,
      }}
    >
      {state.routes.map((route, i) => {
        const { options } = descriptors[route.key];
        const on = state.index === i;
        const color = on ? c.ink : c.mute;
        const label = options.title ?? route.name;
        const badge = Number(options.tabBarBadge ?? 0);
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={badge ? `${label}, ${badge} waiting` : label}
            onPress={() => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!on && !event.defaultPrevented) navigateToTab(route.key);
            }}
            style={({ pressed }) => ({
              flex: 1,
              alignItems: 'center',
              gap: 5,
              paddingBottom: space.sm,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <View style={{ width: 28, height: 4, marginBottom: 6, backgroundColor: on ? c.ink : 'transparent' }} />
            <View>
              {options.tabBarIcon?.({ focused: on, color, size: 22 })}
              {badge ? (
                <View
                  style={{ position: 'absolute', top: -3, right: -9, minWidth: 9, height: 9, backgroundColor: c.ink }}
                />
              ) : null}
            </View>
            <Text
              v="label"
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={{ color, fontSize: 10.5, letterSpacing: 0.9 }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
