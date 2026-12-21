import { Pressable } from 'react-native';
import { useUser } from '@/lib/auth';
import { HAIR, TOUCH, Text, useColors } from '@/ui';
import { go } from './go';

/** The person's initials, top right on every main page. Opens their account. */
export function Corner() {
  const c = useColors();
  const user = useUser();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Your account, ${user.name}`}
      onPress={() => go('/settings')}
      style={({ pressed }) => ({
        width: TOUCH - 8,
        height: TOUCH - 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: HAIR,
        borderColor: c.ink,
        backgroundColor: pressed ? c.band : 'transparent',
      })}
    >
      <Text v="label" maxFontSizeMultiplier={1.2} style={{ letterSpacing: 0.6 }}>
        {user.initials}
      </Text>
    </Pressable>
  );
}
