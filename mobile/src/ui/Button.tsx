import { ActivityIndicator, Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { HAIR, TOUCH, space, useColors } from './theme';
import { Text } from './Text';

type Kind = 'main' | 'plain' | 'danger' | 'quiet';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  title: string;
  kind?: Kind;
  small?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** The mark of the score: two staff lines holding a block. It belongs to the main action of a screen. */
function Mark({ color }: { color: string }) {
  return (
    <View style={{ width: 7, height: 18, borderLeftWidth: HAIR, borderRightWidth: HAIR, borderColor: color }}>
      <View style={{ height: 6, marginTop: 3, backgroundColor: color }} />
    </View>
  );
}

export function Button({ title, kind = 'plain', small, busy, disabled, style, ...rest }: ButtonProps) {
  const c = useColors();
  const off = disabled || busy;
  const main = kind === 'main';
  const ink = off ? c.mute : main ? c.onInk : kind === 'danger' ? c.clashInk : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      hitSlop={small ? { top: 6, bottom: 6, left: 4, right: 4 } : undefined}
      style={({ pressed }) => [
        {
          minHeight: small ? 38 : TOUCH,
          paddingHorizontal: small ? space.md : space.lg,
          paddingVertical: space.sm,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          borderWidth: HAIR,
          borderColor: kind === 'quiet' ? 'transparent' : off ? c.rule : kind === 'danger' ? c.clash : c.ink,
          backgroundColor: off ? c.paper3 : main ? c.ink : 'transparent',
        },
        pressed && (main ? { opacity: 0.82 } : { backgroundColor: c.band }),
        style,
      ]}
      {...rest}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : main ? <Mark color={ink} /> : null}
      <Text v="label" style={{ color: ink, flexShrink: 1, textAlign: 'center' }}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Words that lead somewhere, underlined like every other link. */
export function LinkText({ title, ...rest }: Omit<PressableProps, 'children' | 'style'> & { title: string }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="link" hitSlop={12} {...rest}>
      {({ pressed }) => (
        <Text
          v="small"
          style={{ textDecorationLine: 'underline', textDecorationColor: c.mute, opacity: pressed ? 0.6 : 1 }}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}
