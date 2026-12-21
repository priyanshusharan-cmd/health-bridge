import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, useAnimatedValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { HAIR, space, useColors } from './theme';

interface Message {
  id: number;
  text: string;
  bad: boolean;
}

const SHOWN_FOR = 4000;
let show: ((message: Message) => void) | null = null;
let count = 0;

function say(text: string, bad: boolean) {
  show?.({ id: ++count, text, bad });
  AccessibilityInfo.announceForAccessibility(text);
}

/** A short line at the top of the screen that goes away by itself. Never the only place an important fact is shown. */
export const toast = {
  success: (text: string) => say(text, false),
  error: (text: string) => say(text, true),
};

export function Toaster() {
  const [message, setMessage] = useState<Message | null>(null);
  useEffect(() => {
    show = setMessage;
    return () => {
      show = null;
    };
  }, []);
  return message ? <Line key={message.id} message={message} onGone={() => setMessage(null)} /> : null;
}

function Line({ message, onGone }: { message: Message; onGone: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const shown = useAnimatedValue(0);

  useEffect(() => {
    Animated.timing(shown, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(onGone, SHOWN_FOR);
    return () => clearTimeout(timer);
    // The line is a new component for every message, so this runs once for each.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: insets.top + space.sm,
        left: space.lg,
        right: space.lg,
        opacity: shown, // a fade only, which is also right for people who ask for less motion
      }}
    >
      <Pressable
        accessibilityLabel={message.text}
        accessibilityHint="Dismisses this message"
        onPress={onGone}
        style={{
          padding: space.lg,
          borderWidth: HAIR,
          borderColor: message.bad ? c.clash : c.ink,
          backgroundColor: message.bad ? c.clashWash : c.ink,
        }}
      >
        <Text v="small" tone={message.bad ? 'ink' : 'onInk'}>
          {message.text}
        </Text>
      </Pressable>
    </Animated.View>
  );
}
