import { X } from 'lucide-react-native';
import { createContext, useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack } from './layout';
import { Text } from './Text';
import { Toaster } from './toast';
import { HAIR, TOUCH, space, useColors } from './theme';

interface SheetProps {
  title: string;
  description?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

/** A sheet is a window of its own, above everything else, so locking the app has to hide it separately. */
export const SheetsHidden = createContext(false);

/** A short task on top of the page it belongs to. Swiping it down or pressing back closes it. */
export function Sheet(props: SheetProps) {
  const hidden = useContext(SheetsHidden);
  return (
    <Modal visible={!hidden} animationType="slide" presentationStyle="pageSheet" onRequestClose={props.onClose}>
      <SafeAreaProvider>
        <Body {...props} />
        <Toaster />
      </SafeAreaProvider>
    </Modal>
  );
}

function Body({ title, description, onClose, footer, children }: SheetProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: c.paper, paddingTop: Platform.OS === 'ios' ? 0 : insets.top }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: space.lg,
          paddingRight: space.xs,
          paddingVertical: space.sm,
          borderBottomWidth: HAIR,
          borderColor: c.ink,
        }}
      >
        <Text v="heading" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
        >
          <X size={22} color={c.ink} />
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg }}>
        <Stack gap="xl">
          {description ? <Text tone="mute">{description}</Text> : null}
          {children}
        </Stack>
      </ScrollView>
      {footer ? (
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: space.md,
            padding: space.lg,
            paddingBottom: Math.max(insets.bottom, space.lg),
            borderTopWidth: HAIR,
            borderColor: c.ink,
          }}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
