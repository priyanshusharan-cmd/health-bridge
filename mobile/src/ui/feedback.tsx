import type { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { errorMessage } from '@web/lib/errors';
import { Button } from './Button';
import { Frame, Row, Stack } from './layout';
import { Pattern, type Fill } from './Pattern';
import { Text } from './Text';
import { HAIR, space, useColors } from './theme';

export function Loading({ label = 'Loading' }: { label?: string }) {
  const c = useColors();
  return (
    <View style={{ paddingVertical: space.xxxl, alignItems: 'center' }} accessibilityLabel={label} accessible>
      <ActivityIndicator color={c.ink} />
    </View>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <Frame tone="clash" accessibilityRole="alert">
      <Text>{errorMessage(error) || 'Something went wrong.'}</Text>
      {retry ? <Button small title="Try again" onPress={retry} style={{ alignSelf: 'flex-start' }} /> : null}
    </Frame>
  );
}

/** The error that belongs to a whole form rather than to one field. */
export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Frame tone="clash" accessibilityRole="alert" style={{ paddingVertical: space.md }}>
      <Text v="small">{message}</Text>
    </Frame>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Stack style={{ paddingVertical: space.xl }}>
      <Text v="heading">{title}</Text>
      {children ? <Text tone="mute">{children}</Text> : null}
      {action ? <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>{action}</View> : null}
    </Stack>
  );
}

export function Notice({ title, children, fill = 'wait' }: { title: string; children?: ReactNode; fill?: Fill }) {
  return (
    <Frame tone={fill === 'clash' ? 'clash' : 'quiet'}>
      <Row top>
        <Pattern fill={fill} style={{ marginTop: 3 }} />
        <Stack gap="xs" style={{ flex: 1 }}>
          <Text strong>{title}</Text>
          {typeof children === 'string' ? (
            <Text v="small" tone="mute">
              {children}
            </Text>
          ) : (
            children
          )}
        </Stack>
      </Row>
    </Frame>
  );
}

export function Tag({ label, tone = 'quiet' }: { label: string; tone?: 'quiet' | 'ink' | 'solid' | 'clash' }) {
  const c = useColors();
  const solid = tone === 'solid';
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        borderWidth: HAIR,
        borderColor: { quiet: c.rule, ink: c.ink, solid: c.ink, clash: c.clash }[tone],
        backgroundColor: solid ? c.ink : 'transparent',
        paddingHorizontal: 7,
        paddingVertical: 2,
      }}
    >
      <Text v="label" tone={solid ? 'onInk' : tone === 'clash' ? 'clash' : 'ink'} style={{ fontSize: 11 }}>
        {label}
      </Text>
    </View>
  );
}
