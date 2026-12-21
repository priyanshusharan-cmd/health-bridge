import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';
import { Check as Tick } from 'lucide-react-native';
import { HAIR, TOUCH, font, space, useColors } from './theme';
import { Row, Stack } from './layout';
import { Text } from './Text';

/** A label, whatever is being filled in, and one line of help that gives way to the error when there is one. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <Stack gap="sm">
      <Text v="label">{label}</Text>
      {children}
      {error ? (
        <Text v="small" tone="clash" accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text v="small" tone="mute">
          {hint}
        </Text>
      ) : null}
    </Stack>
  );
}

export type InputRef = ComponentRef<typeof TextInput>;

export interface InputProps extends TextInputProps {
  label: string;
  hint?: string;
  error?: string;
  lines?: number;
  ref?: Ref<InputRef>;
}

export function Input({ label, hint, error, lines, style, ...rest }: InputProps) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <Field label={label} hint={hint} error={error}>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={c.faint}
        selectionColor={c.ink}
        multiline={!!lines}
        textAlignVertical={lines ? 'top' : 'center'}
        maxFontSizeMultiplier={1.8}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        style={[
          {
            minHeight: lines ? lines * 24 + 24 : TOUCH,
            paddingHorizontal: space.md,
            paddingVertical: space.md,
            borderWidth: focused ? 2 : HAIR,
            margin: focused ? 0 : 2 - HAIR, // the frame thickens inwards, so nothing moves
            borderColor: error ? c.clash : c.ink,
            color: c.ink,
            backgroundColor: c.paper,
            fontFamily: font.text,
            fontSize: 16,
          },
          style,
        ]}
      />
    </Field>
  );
}

/** One of a few, all visible. For more than four choices use `Picker`. */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}) {
  const c = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', alignSelf: 'flex-start', borderWidth: HAIR, borderColor: c.ink }}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={{
              minHeight: 44,
              flexShrink: 1,
              justifyContent: 'center',
              paddingHorizontal: space.md,
              borderLeftWidth: i ? HAIR : 0,
              borderColor: c.ink,
              backgroundColor: on ? c.ink : 'transparent',
            }}
          >
            <Text v="label" tone={on ? 'onInk' : 'ink'} center>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Check({
  label,
  checked,
  onChange,
  children,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={() => onChange(!checked)}
      style={{ minHeight: TOUCH, justifyContent: 'center' }}
    >
      <Row top gap="md">
        <View
          style={{
            width: 22,
            height: 22,
            borderWidth: HAIR,
            borderColor: c.ink,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: checked ? c.ink : 'transparent',
          }}
        >
          {checked ? <Tick size={16} color={c.onInk} strokeWidth={3} /> : null}
        </View>
        <View style={{ flex: 1 }}>{children ?? <Text>{label}</Text>}</View>
      </Row>
    </Pressable>
  );
}
