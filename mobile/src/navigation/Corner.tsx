import { Bell } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useUser } from '@/lib/auth';
import { useNotifications } from '@/lib/queries';
import { HAIR, Row, TOUCH, Text, useColors } from '@/ui';
import { go } from './go';

/** Top right on every main page: what is new, and the person's own account. */
export function Corner() {
  const c = useColors();
  const user = useUser();
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <Row gap="sm">
      <Square label={unread ? `Notifications, ${unread} new` : 'Notifications'} to="/notifications">
        <Bell size={21} color={c.ink} strokeWidth={1.6} />
        {unread ? (
          <View style={{ position: 'absolute', top: 7, right: 7, width: 9, height: 9, backgroundColor: c.ink }} />
        ) : null}
      </Square>
      <Square label={`Your account, ${user.name}`} to="/settings" framed>
        <Text v="label" maxFontSizeMultiplier={1.2} style={{ letterSpacing: 0.6 }}>
          {user.initials}
        </Text>
      </Square>
    </Row>
  );
}

function Square({ label, to, framed, children }: { label: string; to: string; framed?: boolean; children: ReactNode }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => go(to)}
      hitSlop={4}
      style={({ pressed }) => ({
        width: TOUCH - 8,
        height: TOUCH - 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: framed ? HAIR : 0,
        borderColor: c.ink,
        backgroundColor: pressed ? c.band : 'transparent',
      })}
    >
      {children}
    </Pressable>
  );
}
