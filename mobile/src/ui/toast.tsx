import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { HAIR, space, useColors } from './theme';

interface Message {
  id: number;
  text: string;
  bad: boolean;
}

const SHOWN_FOR = 4000;

/**
 * The message lives outside React, because the sheet it was said in is often gone a moment later. An open
 * sheet is a window above the page, so the message is drawn in whichever window is on top.
 */
let message: Message | null = null;
let count = 0;
const windows: string[] = [];
const watching = new Set<() => void>();

const changed = () => watching.forEach((tell) => tell());
const watch = (tell: () => void) => {
  watching.add(tell);
  return () => void watching.delete(tell);
};

function put(next: Message | null) {
  message = next;
  changed();
}

function say(text: string, bad: boolean) {
  put({ id: ++count, text, bad });
  AccessibilityInfo.announceForAccessibility(text);
}

/** A short line at the top of the screen that goes away by itself. Never the only place an important fact is shown. */
export const toast = {
  success: (text: string) => say(text, false),
  error: (text: string) => say(text, true),
};

/** Belongs once in the app and once in every sheet. */
export function Toaster() {
  const me = useId();
  useEffect(() => {
    windows.push(me);
    changed();
    return () => {
      windows.splice(windows.indexOf(me), 1);
      changed();
    };
  }, [me]);
  const mine = useSyncExternalStore(watch, () => (windows.at(-1) === me ? message : null));
  return mine ? <Line key={mine.id} message={mine} onGone={() => put(null)} /> : null;
}

function Line({ message, onGone }: { message: Message; onGone: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [shown] = useState(() => new Animated.Value(0));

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
