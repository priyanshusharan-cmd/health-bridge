import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { HAIR, space, useColors, type Space } from './theme';

/** Things under each other, evenly spaced. */
export function Stack({ gap = 'md', style, ...rest }: ViewProps & { gap?: Space }) {
  return <View style={[{ gap: space[gap] }, style]} {...rest} />;
}

/** Things beside each other. `apart` sends them to the two edges. */
export function Row({
  gap = 'md',
  apart,
  wrap,
  top,
  style,
  ...rest
}: ViewProps & { gap?: Space; apart?: boolean; wrap?: boolean; top?: boolean }) {
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: top ? 'flex-start' : 'center', gap: space[gap] },
        apart && { justifyContent: 'space-between' },
        wrap && { flexWrap: 'wrap' },
        style,
      ]}
      {...rest}
    />
  );
}

/** Takes the room that is left, and lets long words wrap instead of pushing their neighbour off the screen. */
export function Grow({ style, ...rest }: ViewProps) {
  return <View style={[{ flex: 1, minWidth: 0 }, style]} {...rest} />;
}

export function Rule({ strong }: { strong?: boolean }) {
  const c = useColors();
  return <View style={{ height: strong ? HAIR : 1, backgroundColor: strong ? c.ink : c.rule }} />;
}

/** A framed block for the one thing on a screen that matters most. */
export function Frame({ tone = 'ink', style, ...rest }: ViewProps & { tone?: 'ink' | 'quiet' | 'clash' }) {
  const c = useColors();
  return (
    <View
      style={[
        { borderWidth: HAIR, borderColor: { ink: c.ink, quiet: c.rule, clash: c.clash }[tone], padding: space.lg },
        tone === 'clash' && { backgroundColor: c.clashWash },
        { gap: space.md },
        style,
      ]}
      {...rest}
    />
  );
}

/** Rows with a thin line between them. */
export function List<T>({
  items,
  keyOf,
  children,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  children: (item: T) => ReactNode;
}) {
  return (
    <View>
      {items.map((item, i) => (
        <View key={keyOf(item)}>
          {i ? <Rule /> : null}
          {children(item)}
        </View>
      ))}
    </View>
  );
}
