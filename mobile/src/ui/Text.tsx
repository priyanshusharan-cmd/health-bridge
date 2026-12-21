import { Text as NativeText, type TextProps as NativeTextProps, type TextStyle } from 'react-native';
import { font, useColors } from './theme';

const VARIANTS = {
  display: { fontFamily: font.display, fontSize: 36, lineHeight: 42, textTransform: 'uppercase' },
  number: { fontFamily: font.display, fontSize: 26, lineHeight: 32, fontVariant: ['tabular-nums'] },
  heading: { fontFamily: font.strong, fontSize: 22, lineHeight: 28 },
  lead: { fontFamily: font.text, fontSize: 18, lineHeight: 28 },
  body: { fontFamily: font.text, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: font.text, fontSize: 14.5, lineHeight: 20 },
  tiny: { fontFamily: font.text, fontSize: 13, lineHeight: 18 },
  label: {
    fontFamily: font.label,
    fontSize: 12.5,
    lineHeight: 17,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
} satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof VARIANTS;

// Everything follows the text size chosen in the phone's settings; large type is only kept from doubling.
const LARGEST: Partial<Record<TextVariant, number>> = { display: 1.4, number: 1.5, label: 1.6 };

export interface TextProps extends NativeTextProps {
  v?: TextVariant;
  tone?: 'ink' | 'mute' | 'clash' | 'onInk';
  strong?: boolean;
  struck?: boolean;
  center?: boolean;
}

export function Text({ v = 'body', tone = 'ink', strong, struck, center, style, ...rest }: TextProps) {
  const c = useColors();
  const color = { ink: c.ink, mute: c.mute, clash: c.clashInk, onInk: c.onInk }[tone];
  return (
    <NativeText
      maxFontSizeMultiplier={LARGEST[v] ?? 2}
      style={[
        VARIANTS[v],
        { color },
        strong && { fontFamily: font.strong },
        struck && { textDecorationLine: 'line-through' },
        center && { textAlign: 'center' },
        style,
      ]}
      {...rest}
    />
  );
}
